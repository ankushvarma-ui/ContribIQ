"""What the Express backend sends: one issue and its numbered evidence items."""
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

# ---------- request from the backend ----------

EvidenceKind = Literal[
    "issue_description", "error_message", "stack_frame", "code_block", "identifier",
    "contributing_doc", "source_snippet", "file_reference", "related_pr", "related_issue",
]


class IssueIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(max_length=300)
    body: str = Field(default="", max_length=8000)
    labels: list[str] = Field(default_factory=list, max_length=20)


class EvidenceIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(pattern=r"^E\d{1,3}$")
    kind: EvidenceKind
    title: str = Field(max_length=200)
    path: Optional[str] = Field(default=None, max_length=200)
    line_start: Optional[int] = Field(default=None, ge=1)
    line_end: Optional[int] = Field(default=None, ge=1)
    excerpt: str = Field(max_length=1600)


class AnalysisRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    issue: IssueIn
    evidence: list[EvidenceIn] = Field(min_length=1, max_length=25)
