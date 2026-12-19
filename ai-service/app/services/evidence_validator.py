"""Checks a model answer against the evidence that was sent. Any broken rule rejects the whole report."""
import re

from app.schemas.request import AnalysisRequest
from app.schemas.response import AnalysisReport

PATH_RE = re.compile(r"(?<![\w/.-])((?:[\w@.-]+/)+[\w.-]+\.(?:js|mjs|cjs|jsx|ts|tsx|json|md|css|html))(?![\w])")
SOURCE_KINDS = {"source_snippet", "file_reference", "contributing_doc"}


class ReportRejected(Exception):
    """The model answered, but the answer broke the evidence rules."""


def validate_report(report: AnalysisReport, req: AnalysisRequest) -> AnalysisReport:
    """Reject answers that cite evidence we did not send, lines outside it, or files not in it.
    A valid citation shows where a claim points; it does not make the claim true."""
    by_id = {e.id: e for e in req.evidence}
    known_paths = {e.path for e in req.evidence if e.path}
    issue_text = req.issue.body + "\n" + "\n".join(e.excerpt for e in req.evidence if not e.path)

    for c in report.claims:
        if any(i not in by_id for i in c.evidence_ids):
            raise ReportRejected("claim cites evidence that was not supplied")
        if c.state != "insufficient_evidence" and not c.evidence_ids:
            raise ReportRejected("technical claim has no evidence reference")
        # Issue text is third-party prose; only repository content can confirm a fact.
        if c.state == "source_confirmed" and not any(by_id[i].kind in SOURCE_KINDS for i in c.evidence_ids):
            raise ReportRejected("source-confirmed claim cites no repository source evidence")
        if c.location:
            ev = by_id.get(c.location.evidence_id)
            if ev is None or c.location.evidence_id not in c.evidence_ids:
                raise ReportRejected("location cites unsupplied evidence")
            if ev.line_start is None or ev.line_end is None or not (ev.line_start <= c.location.line <= ev.line_end):
                raise ReportRejected("line reference outside supplied evidence")
    for s in report.investigation_steps:
        if any(i not in by_id for i in s.evidence_ids):
            raise ReportRejected("step cites evidence that was not supplied")

    text = "\n".join([report.summary, *(c.text for c in report.claims), *(s.text for s in report.investigation_steps)])
    for m in PATH_RE.finditer(text):
        if m.group(1) not in known_paths and m.group(1) not in issue_text:
            raise ReportRejected("report names a file that is not in the evidence")
    return report
