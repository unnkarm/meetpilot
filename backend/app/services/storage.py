"""Storage provider supporting local disk and S3-compatible (AWS S3 / Cloudflare R2) backends."""

import logging
import tempfile
import uuid
from abc import ABC, abstractmethod
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

from fastapi import UploadFile

from app.core.app_config import APP_CONFIG
from app.core.config import settings

logger = logging.getLogger(__name__)


def is_s3_enabled() -> bool:
    backend = (settings.STORAGE_BACKEND or APP_CONFIG.storage_provider or "local").lower()
    return (
        backend == "s3"
        and bool(settings.S3_BUCKET)
        and bool(settings.S3_ACCESS_KEY_ID)
        and bool(settings.S3_SECRET_ACCESS_KEY)
    )


def _get_s3_client():
    import boto3
    from botocore.config import Config

    kwargs: dict = {
        "service_name": "s3",
        "region_name": settings.S3_REGION or "auto",
        "aws_access_key_id": settings.S3_ACCESS_KEY_ID,
        "aws_secret_access_key": settings.S3_SECRET_ACCESS_KEY,
        "config": Config(signature_version="s3v4"),
    }
    if settings.S3_ENDPOINT_URL:
        kwargs["endpoint_url"] = settings.S3_ENDPOINT_URL
    return boto3.client(**kwargs)


def _parse_s3_url(storage_url: str) -> tuple[str, str]:
    raw = storage_url.removeprefix("s3://")
    bucket, _, key = raw.partition("/")
    if not bucket or not key:
        raise ValueError(f"Invalid S3 storage URL: {storage_url}")
    return bucket, key


def build_object_key(meeting_id: uuid.UUID, filename: str | None) -> str:
    suffix = Path(filename or "").suffix or ".bin"
    return f"audio/{meeting_id}{suffix}"


class StorageProvider(ABC):
    @abstractmethod
    def save(self, file: UploadFile, meeting_id: uuid.UUID) -> str:
        raise NotImplementedError

    @abstractmethod
    def get(self, url: str) -> Path:
        raise NotImplementedError

    @abstractmethod
    def get_url(self, path: Path) -> str:
        raise NotImplementedError

    @abstractmethod
    def delete(self, url: str) -> None:
        raise NotImplementedError

    @abstractmethod
    def exists(self, url: str) -> bool:
        raise NotImplementedError


class LocalStorageProvider(StorageProvider):
    @property
    def root(self) -> Path:
        # Respect patched APP_CONFIG.storage_dir in unit tests, otherwise settings.STORAGE_DIR.
        configured = APP_CONFIG.storage_dir if APP_CONFIG.storage_dir != "./storage" else (settings.STORAGE_DIR or APP_CONFIG.storage_dir)
        return Path(configured).resolve()

    def get(self, url: str) -> Path:
        if not url.startswith("local://"):
            raise ValueError("Unsupported storage URL")
        raw = Path(url.removeprefix("local://"))
        candidate = (raw if raw.is_absolute() else Path.cwd() / raw).resolve()
        if not candidate.is_relative_to(self.root):
            candidate = (self.root / raw).resolve()
        if not candidate.is_relative_to(self.root):
            raise ValueError("Storage path escapes configured root")
        return candidate

    def get_url(self, path: Path) -> str:
        path = path.resolve()
        if not path.is_relative_to(self.root):
            raise ValueError("Storage path escapes configured root")
        return f"local://{path.relative_to(self.root).as_posix()}"

    def save(self, file: UploadFile, meeting_id: uuid.UUID) -> str:
        suffix = Path(file.filename or "").suffix.lower()
        if suffix not in APP_CONFIG.uploads.audio_extensions:
            raise ValueError(f"Unsupported audio format: {suffix or 'none'}")
        destination = self.root / "audio" / f"{meeting_id}{suffix}"
        destination.parent.mkdir(parents=True, exist_ok=True)
        total = 0
        try:
            with destination.open("wb") as output:
                while block := file.file.read(1024 * 1024):
                    total += len(block)
                    if total > APP_CONFIG.uploads.max_audio_bytes:
                        raise ValueError("Audio upload exceeds configured size limit")
                    output.write(block)
            if total == 0:
                raise ValueError("Audio upload is empty")
        except Exception:
            destination.unlink(missing_ok=True)
            raise
        return self.get_url(destination)

    def delete(self, url: str) -> None:
        self.get(url).unlink(missing_ok=True)

    def exists(self, url: str) -> bool:
        return self.get(url).exists()


def get_storage_provider() -> StorageProvider:
    if APP_CONFIG.storage_provider == "local":
        return LocalStorageProvider()
    raise ValueError(f"Unsupported storage provider: {APP_CONFIG.storage_provider}")


def create_presigned_upload_url(
    meeting_id: uuid.UUID,
    filename: str,
    content_type: str = "audio/mpeg",
    expires_in: int = 900,
) -> dict[str, str]:
    """Generates a direct-to-S3/R2 pre-signed PUT URL when S3 is configured, else returns local fallback hint."""
    if not is_s3_enabled():
        return {
            "backend": "local",
            "upload_url": "",
            "storage_url": "",
            "method": "MULTIPART",
        }

    key = build_object_key(meeting_id, filename)
    client = _get_s3_client()
    upload_url = client.generate_presigned_url(
        "put_object",
        Params={
            "Bucket": settings.S3_BUCKET,
            "Key": key,
            "ContentType": content_type,
        },
        ExpiresIn=expires_in,
    )
    return {
        "backend": "s3",
        "upload_url": upload_url,
        "storage_url": f"s3://{settings.S3_BUCKET}/{key}",
        "method": "PUT",
    }


def create_presigned_download_url(storage_url: str, expires_in: int = 3600) -> str:
    bucket, key = _parse_s3_url(storage_url)
    client = _get_s3_client()
    return client.generate_presigned_url(
        "get_object",
        Params={"Bucket": bucket, "Key": key},
        ExpiresIn=expires_in,
    )


def save_upload(file: UploadFile, meeting_id: uuid.UUID) -> str:
    if is_s3_enabled():
        suffix = Path(file.filename or "").suffix.lower()
        if suffix not in APP_CONFIG.uploads.audio_extensions:
            raise ValueError(f"Unsupported audio format: {suffix or 'none'}")
        key = build_object_key(meeting_id, file.filename)
        client = _get_s3_client()
        file.file.seek(0)
        client.upload_fileobj(
            file.file,
            settings.S3_BUCKET,
            key,
            ExtraArgs={"ContentType": file.content_type or "application/octet-stream"},
        )
        return f"s3://{settings.S3_BUCKET}/{key}"
    return get_storage_provider().save(file, meeting_id)


def save_bytes(data: bytes, meeting_id: uuid.UUID, ext: str = ".m4a", content_type: str = "audio/mp4") -> str:
    """Persists raw bytes (e.g., Zoom cloud recording import) to S3/R2 or local disk."""
    clean_ext = ext if ext.startswith(".") else f".{ext}"
    if is_s3_enabled():
        key = f"audio/{meeting_id}{clean_ext}"
        client = _get_s3_client()
        client.put_object(
            Bucket=settings.S3_BUCKET,
            Key=key,
            Body=data,
            ContentType=content_type,
        )
        return f"s3://{settings.S3_BUCKET}/{key}"

    provider = LocalStorageProvider()
    dest = provider.root / "audio" / f"{meeting_id}{clean_ext}"
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(data)
    return provider.get_url(dest)


def resolve_local_path(storage_url: str | None) -> Path:
    if not storage_url:
        raise ValueError("Missing storage URL")
    return get_storage_provider().get(storage_url)


@contextmanager
def materialize_audio_path(storage_url: str) -> Iterator[Path]:
    """Yields a local filesystem Path for audio processing, downloading S3/R2 objects to a temp file when needed."""
    if storage_url.startswith("local://"):
        yield resolve_local_path(storage_url)
        return

    if storage_url.startswith("s3://"):
        bucket, key = _parse_s3_url(storage_url)
        suffix = Path(key).suffix or ".bin"
        client = _get_s3_client()
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
            tmp_path = Path(tmp.name)
        try:
            client.download_file(bucket, key, str(tmp_path))
            yield tmp_path
        finally:
            try:
                tmp_path.unlink(missing_ok=True)
            except Exception:
                pass
        return

    raise ValueError(f"Unsupported storage backend for URL: {storage_url}")


def delete_stored_audio(storage_url: str | None) -> None:
    if not storage_url:
        return
    try:
        if storage_url.startswith("local://"):
            get_storage_provider().delete(storage_url)
        elif storage_url.startswith("s3://"):
            bucket, key = _parse_s3_url(storage_url)
            client = _get_s3_client()
            client.delete_object(Bucket=bucket, Key=key)
    except Exception as exc:
        logger.warning("Failed deleting stored audio %s: %s", storage_url, exc)
