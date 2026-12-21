"""Optional model-based grading. Subjective by nature, so it is reported separately
from the deterministic metrics and only runs when a judge provider is configured.

The judge sees the question, the reference answer, the sources the answer cited and
the answer itself, and returns a structured verdict.
"""

from pydantic import BaseModel, Field

from learnassist.llm import Provider
from learnassist.safety import UNTRUSTED_SOURCES_RULE, source_block


class Verdict(BaseModel):
    correct: bool = Field(description="The answer agrees with the reference answer on every point that matters.")
    faithful: bool = Field(description="Every claim in the answer is supported by the cited sources.")
    unsupported_claims: list[str] = Field(description="Claims in the answer that the cited sources do not support.")
    reasoning: str = Field(description="Two or three sentences explaining the verdict.")


JUDGE_SYSTEM = f"""You grade answers produced by a course assistant. Be strict and literal.
An answer is correct if it agrees with the reference answer on every point that matters;
extra detail is fine if it is true according to the sources.
An answer is faithful only if every claim it makes is supported by the cited sources.

{UNTRUSTED_SOURCES_RULE}"""


def judge_answer(judge: Provider, question: str, reference: str, answer: str, cited: list[dict]) -> Verdict:
    sources = "\n\n".join(source_block(c["source_id"], c["label"], c["text"]) for c in cited) or "(no sources cited)"
    prompt = (f"<sources>\n{sources}\n</sources>\n\n<question>{question}</question>\n\n"
              f"<reference_answer>{reference}</reference_answer>\n\n<answer_to_grade>{answer}</answer_to_grade>")
    return judge.generate(JUDGE_SYSTEM, prompt, Verdict)
