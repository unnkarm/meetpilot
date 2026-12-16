"""add saas billing, quota, invite codes, and meeting sharing

Revision ID: g7b8c9d0e1f2
Revises: f6a7b8c9d0e1
Create Date: 2026-12-16 16:15:00.000000

"""
from typing import Sequence, Union
from alembic import op


revision: str = "g7b8c9d0e1f2"
down_revision: Union[str, None] = "f6a7b8c9d0e1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("""
        DO $$
        BEGIN
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'workspaces' AND column_name = 'plan_tier') THEN
                ALTER TABLE workspaces ADD COLUMN plan_tier VARCHAR(32) NOT NULL DEFAULT 'free';
            END IF;
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'workspaces' AND column_name = 'stripe_customer_id') THEN
                ALTER TABLE workspaces ADD COLUMN stripe_customer_id VARCHAR(255);
                CREATE INDEX IF NOT EXISTS ix_workspaces_stripe_customer_id ON workspaces (stripe_customer_id);
            END IF;
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'workspaces' AND column_name = 'stripe_subscription_id') THEN
                ALTER TABLE workspaces ADD COLUMN stripe_subscription_id VARCHAR(255);
                CREATE INDEX IF NOT EXISTS ix_workspaces_stripe_subscription_id ON workspaces (stripe_subscription_id);
            END IF;
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'workspaces' AND column_name = 'subscription_status') THEN
                ALTER TABLE workspaces ADD COLUMN subscription_status VARCHAR(32) NOT NULL DEFAULT 'active';
            END IF;
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'workspaces' AND column_name = 'monthly_minutes_used') THEN
                ALTER TABLE workspaces ADD COLUMN monthly_minutes_used INTEGER NOT NULL DEFAULT 0;
            END IF;
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'workspaces' AND column_name = 'monthly_minutes_limit') THEN
                ALTER TABLE workspaces ADD COLUMN monthly_minutes_limit INTEGER NOT NULL DEFAULT 180;
            END IF;
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'workspaces' AND column_name = 'max_members') THEN
                ALTER TABLE workspaces ADD COLUMN max_members INTEGER NOT NULL DEFAULT 5;
            END IF;
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'workspaces' AND column_name = 'billing_cycle_reset_at') THEN
                ALTER TABLE workspaces ADD COLUMN billing_cycle_reset_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
            END IF;
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'workspaces' AND column_name = 'invite_code') THEN
                ALTER TABLE workspaces ADD COLUMN invite_code VARCHAR(64);
                CREATE UNIQUE INDEX IF NOT EXISTS ix_workspaces_invite_code ON workspaces (invite_code);
            END IF;

            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'meetings' AND column_name = 'share_token') THEN
                ALTER TABLE meetings ADD COLUMN share_token VARCHAR(64);
                CREATE UNIQUE INDEX IF NOT EXISTS ix_meetings_share_token ON meetings (share_token);
            END IF;
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'meetings' AND column_name = 'is_sample') THEN
                ALTER TABLE meetings ADD COLUMN is_sample BOOLEAN NOT NULL DEFAULT FALSE;
            END IF;
        END $$;
    """)


def downgrade() -> None:
    op.execute("""
        ALTER TABLE meetings DROP COLUMN IF EXISTS is_sample;
        ALTER TABLE meetings DROP COLUMN IF EXISTS share_token;
        ALTER TABLE workspaces DROP COLUMN IF EXISTS invite_code;
        ALTER TABLE workspaces DROP COLUMN IF EXISTS billing_cycle_reset_at;
        ALTER TABLE workspaces DROP COLUMN IF EXISTS max_members;
        ALTER TABLE workspaces DROP COLUMN IF EXISTS monthly_minutes_limit;
        ALTER TABLE workspaces DROP COLUMN IF EXISTS monthly_minutes_used;
        ALTER TABLE workspaces DROP COLUMN IF EXISTS subscription_status;
        ALTER TABLE workspaces DROP COLUMN IF EXISTS stripe_subscription_id;
        ALTER TABLE workspaces DROP COLUMN IF EXISTS stripe_customer_id;
        ALTER TABLE workspaces DROP COLUMN IF EXISTS plan_tier;
    """)
