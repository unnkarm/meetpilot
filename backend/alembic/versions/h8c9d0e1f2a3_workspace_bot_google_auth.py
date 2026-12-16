"""add workspace bot google auth fields

Revision ID: h8c9d0e1f2a3
Revises: g7b8c9d0e1f2
Create Date: 2026-12-16 23:10:00.000000

"""
from typing import Sequence, Union
from alembic import op


revision: str = "h8c9d0e1f2a3"
down_revision: Union[str, None] = "g7b8c9d0e1f2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("""
        DO $$
        BEGIN
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'workspaces' AND column_name = 'bot_google_email') THEN
                ALTER TABLE workspaces ADD COLUMN bot_google_email VARCHAR(255);
            END IF;
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'workspaces' AND column_name = 'bot_google_connected_at') THEN
                ALTER TABLE workspaces ADD COLUMN bot_google_connected_at TIMESTAMPTZ;
            END IF;
        END $$;
    """)


def downgrade() -> None:
    op.execute("""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'workspaces' AND column_name = 'bot_google_connected_at') THEN
                ALTER TABLE workspaces DROP COLUMN bot_google_connected_at;
            END IF;
            IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'workspaces' AND column_name = 'bot_google_email') THEN
                ALTER TABLE workspaces DROP COLUMN bot_google_email;
            END IF;
        END $$;
    """)
