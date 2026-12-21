"""A small study agent that picks one tool per request and says why.

Routing is rule-based on purpose. The same request always goes to the same tool,
the matched phrase is shown to the student as the reason, and the router can be
tested exactly (see evals/routing_cases.json). An LLM router would handle more
phrasings but would be harder to predict and to test; that trade-off is noted in
the README.
"""

import re
from dataclasses import asdict, dataclass

from learnassist.llm import ProviderOutputError, ProviderRegistry, ProviderUnavailable
from learnassist.rag import Assistant
from learnassist.study_tools import StudyTools

ROUTES = [
    ("generate_practice_quiz",
     r"\b(quiz(?:zes)?|test me|practice (?:questions?|problems?|test|exam)|mock exam|"
     r"(?:prepare|prep|study|get ready|review) for (?:the |my |an |our )?(?:exam|midterm|final|test))\b",
     "Practice questions are the most useful way to prepare for an exam."),
    ("make_flashcards", r"\b(flash ?cards?|memori[sz]e|drill me)\b",
     "Flashcards suit memorizing terms and facts."),
    ("summarize_material", r"\b(summari[sz]e|summary|overview|recap|tl;?dr|key points|main ideas)\b",
     "A summary condenses the material into key points."),
    ("explain_concept",
     r"\b(explain|help me understand|i don'?t (?:get|understand)|confused (?:about|by)|intuition (?:behind|for)|break down|eli5)\b",
     "An explanation with an example works best for understanding a concept."),
]
DEFAULT_TOOL = "answer_question"
DEFAULT_REASON = "No study-tool phrase matched, so this is treated as a question about the course materials."

TOPIC_AFTER = re.compile(r"\b(?:on|about|covering|regarding|for)\s+(?:the\s+)?(.+?)[?.!]*$", re.IGNORECASE)
FILLER = re.compile(
    r"\b(please|can you|could you|me|i|my|a|an|the|some|to|of|what|is|are|help|give|make|write|create|"
    r"generate|want|need|get|ready|prepare|study|review|for|on|about|reading|readings|notes)\b",
    re.IGNORECASE,
)
EXAM_WORDS = re.compile(r"^(?:exam|midterm|final(?: exam)?|test)$", re.IGNORECASE)


@dataclass
class Decision:
    tool: str
    reason: str
    matched: str | None
    topic: str | None
    difficulty: str


def route(message: str) -> Decision:
    text = message.strip()
    for tool, pattern, why in ROUTES:
        match = re.search(pattern, text, re.IGNORECASE)
        if match:
            return Decision(tool, f'Matched "{match.group(0)}". {why}', match.group(0),
                            extract_topic(text, match.group(0)), detect_difficulty(text))
    return Decision(DEFAULT_TOOL, DEFAULT_REASON, None, text, detect_difficulty(text))


def extract_topic(text: str, trigger: str) -> str | None:
    after = TOPIC_AFTER.search(text)
    if after and not EXAM_WORDS.match(after.group(1).strip()):
        topic = after.group(1)
    else:
        topic = text.replace(trigger, " ")
    topic = re.sub(r"\b(easy|medium|hard|difficult|challenging|advanced|basic)\b", " ", topic, flags=re.IGNORECASE)
    topic = re.sub(r"\b(exam|midterm|final|test|questions?|quiz)\b", " ", topic, flags=re.IGNORECASE)
    topic = FILLER.sub(" ", topic)
    topic = re.sub(r"[^\w\s+\-']", " ", topic)
    topic = re.sub(r"\s+", " ", topic).strip()
    return topic or None


def detect_difficulty(text: str) -> str:
    if re.search(r"\b(easy|basic|beginner|simple)\b", text, re.IGNORECASE):
        return "easy"
    if re.search(r"\b(hard|difficult|challenging|advanced|tricky)\b", text, re.IGNORECASE):
        return "hard"
    return "medium"


class StudyAgent:
    def __init__(self, assistant: Assistant, tools: StudyTools, providers: ProviderRegistry):
        self.assistant = assistant
        self.tools = tools
        self.providers = providers

    def run(self, message: str, course_id: int | None, provider_name: str | None = None, scope: str = "course") -> dict:
        """scope "course" works from the course's readings; "general" answers any topic from the model."""
        decision = route(message)
        provider_name = provider_name or self.providers.default_name()
        general = scope == "general" or course_id is None
        tool_course = None if general else course_id
        response = {"decision": asdict(decision), "scope": "general" if general else "course", "output": None, "error": None}
        try:
            if decision.tool == DEFAULT_TOOL:
                answer = (self.assistant.answer_general(message, provider_name) if general
                          else self.assistant.answer(message, course_id, provider_name))
                response["output"] = answer.to_dict()
                return response
            provider = self.providers.get(provider_name)
            topic = decision.topic if not general else (decision.topic or message)
            if decision.tool == "generate_practice_quiz":
                response["output"] = self.tools.quiz(provider, tool_course, topic, decision.difficulty)
            elif decision.tool == "make_flashcards":
                response["output"] = self.tools.flashcards(provider, tool_course, topic)
            elif decision.tool == "summarize_material":
                response["output"] = self.tools.summarize(provider, tool_course, topic=topic)
            else:
                response["output"] = self.tools.explain(provider, tool_course, decision.topic or message)
        except (ProviderUnavailable, ProviderOutputError) as error:
            response["error"] = str(error)
        return response
