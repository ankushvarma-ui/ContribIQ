"""What the model must produce, and the strict, size-limited report returned to the backend."""
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

ClaimState = Literal["source_confirmed", "unverified_hypothesis", "insufficient_evidence"]

# ---------- what the model must produce (no length limits: structured outputs do not support them) ----------
class LlmLocation(BaseModel):
    evidence_id: str
    line: int


class LlmClaim(BaseModel):
    text: str
    state: ClaimState
    evidence_ids: list[str]
    location: Optional[LlmLocation] = None


class LlmStep(BaseModel):
    text: str
    evidence_ids: list[str]


class LlmReport(BaseModel):
    summary: str
    reported_behaviour: Optional[str] = None
    expected_behaviour: Optional[str] = None
    claims: list[LlmClaim]
    investigation_steps: list[LlmStep]
    learning_requirements: list[str]
    clarification_questions: list[str]


# ---------- strict, size-limited report returned to the backend ----------
_ids = Field(default_factory=list, max_length=10)


class Location(BaseModel):
    model_config = ConfigDict(extra="forbid")
    evidence_id: str = Field(pattern=r"^E\d{1,3}$")
    line: int = Field(ge=1)


class Claim(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(min_length=1, max_length=800)
    state: ClaimState
    evidence_ids: list[str] = _ids
    location: Optional[Location] = None


class Step(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(min_length=1, max_length=600)
    evidence_ids: list[str] = _ids


class AnalysisReport(BaseModel):
    model_config = ConfigDict(extra="forbid")
    summary: str = Field(min_length=1, max_length=2000)
    reported_behaviour: Optional[str] = Field(default=None, max_length=1500)
    expected_behaviour: Optional[str] = Field(default=None, max_length=1500)
    claims: list[Claim] = Field(max_length=20)
    investigation_steps: list[Step] = Field(max_length=15)
    learning_requirements: list[str] = Field(max_length=10)
    clarification_questions: list[str] = Field(max_length=10)


class AnalysisResponse(BaseModel):
    provider: str
    report: AnalysisReport
