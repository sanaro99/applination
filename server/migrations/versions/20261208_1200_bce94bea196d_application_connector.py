"""Add application answer records and scoped MCP credentials."""
from alembic import op
import sqlalchemy as sa

revision = "bce94bea196d"
down_revision = "a79c042d651f"
branch_labels = depends_on = None


def upgrade():
    op.add_column("application", sa.Column("tracked_url_key", sa.String(), nullable=True))
    op.create_index("uq_application_tracking_key", "application",
                    ["user_id", "tracked_url_key"], unique=True)
    op.create_table(
        "applicationanswer",
        sa.Column("application_id", sa.Integer(), sa.ForeignKey("application.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("question_key", sa.String(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("appuser.id"), nullable=False),
        sa.Column("question", sa.String(), nullable=False),
        sa.Column("answer", sa.Text(), nullable=False),
        sa.Column("source", sa.String(), nullable=False),
        sa.Column("recorded_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_applicationanswer_user_id", "applicationanswer", ["user_id"])
    op.create_table(
        "mcpconnection",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("token_hash", sa.String(), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("appuser.id"), nullable=False),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("can_write", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_mcpconnection_token_hash", "mcpconnection", ["token_hash"], unique=True)
    op.create_index("ix_mcpconnection_user_id", "mcpconnection", ["user_id"])


def downgrade():
    op.drop_table("mcpconnection")
    op.drop_table("applicationanswer")
    op.drop_index("uq_application_tracking_key", table_name="application")
    op.drop_column("application", "tracked_url_key")
