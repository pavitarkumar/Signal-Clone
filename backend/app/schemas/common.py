from datetime import datetime, timezone
from typing import Annotated
from pydantic import AfterValidator


def ensure_utc(dt: datetime) -> datetime:
    """Attach UTC timezone to naive SQLite datetimes so JSON outputs include an explicit offset."""
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


UtcDatetime = Annotated[datetime, AfterValidator(ensure_utc)]
