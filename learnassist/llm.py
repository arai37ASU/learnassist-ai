"""Language-model providers behind one small interface: generate(system, prompt, schema).

Every provider returns a Pydantic object that already passed validation, or raises
one of two errors whose messages are safe to show to a student:
- ProviderUnavailable: not configured, unreachable, or rejected the credentials.
- ProviderOutputError: answered, but the answer did not fit the schema.
"""

import logging
import os
import time
from dataclasses import dataclass
from typing import Protocol, TypeVar

import anthropic
import httpx
from dotenv import dotenv_values
from pydantic import BaseModel, ValidationError

from learnassist.config import Settings

logger = logging.getLogger(__name__)
T = TypeVar("T", bound=BaseModel)

FALLBACK_BETA = "server-side-fallback-2026-07-01"


class ProviderUnavailable(RuntimeError):
    pass


class ProviderOutputError(RuntimeError):
    pass


@dataclass
class Usage:
    input_tokens: int = 0
    output_tokens: int = 0


class Provider(Protocol):
    name: str
    model: str

    def generate(self, system: str, prompt: str, schema: type[T]) -> T: ...


class AnthropicProvider:
    name = "anthropic"

    def __init__(self, model: str, timeout: float, client: anthropic.Anthropic | None = None):
        self.model = model
        self.client = client or anthropic.Anthropic(timeout=timeout, max_retries=2)
        self.last_usage = Usage()

    def generate(self, system: str, prompt: str, schema: type[T]) -> T:
        kwargs = {}
        if "haiku" not in self.model:  # server-side refusal fallback is not offered for Haiku
            kwargs = {"betas": [FALLBACK_BETA], "fallbacks": "default"}
        try:
            response = self.client.beta.messages.parse(
                model=self.model,
                max_tokens=8000,
                system=system,
                messages=[{"role": "user", "content": prompt}],
                output_format=schema,
                output_config={"effort": "low"},
                **kwargs,
            )
        except anthropic.AuthenticationError as error:
            raise ProviderUnavailable("The Anthropic API rejected the API key.") from error
        except anthropic.RateLimitError as error:
            raise ProviderUnavailable("The Anthropic API is rate limiting requests. Try again shortly.") from error
        except anthropic.APIConnectionError as error:
            raise ProviderUnavailable("Could not reach the Anthropic API.") from error
        except anthropic.APIStatusError as error:
            logger.warning("Anthropic request failed: %s", error)
            raise ProviderUnavailable(f"The Anthropic API returned an error ({error.status_code}).") from error
        except ValidationError as error:
            logger.warning("Anthropic output failed validation: %s", error)
            raise ProviderOutputError("The model's response did not match the expected format.") from error

        self.last_usage = Usage(response.usage.input_tokens, response.usage.output_tokens)
        if response.stop_reason == "refusal":
            raise ProviderOutputError("The model declined this request.")
        if response.stop_reason == "max_tokens" or response.parsed_output is None:
            raise ProviderOutputError("The model's response was incomplete.")
        return response.parsed_output


class OllamaProvider:
    """A local model served by Ollama. Its JSON-schema output mode constrains decoding,
    and the result is still validated because small models can produce valid JSON with wrong content."""

    name = "ollama"

    def __init__(self, url: str, model: str, timeout: float, http: httpx.Client | None = None):
        self.url = url.rstrip("/")
        self.model = model
        self.http = http or httpx.Client(timeout=timeout)
        self.last_usage = Usage()

    def is_reachable(self) -> bool:
        try:
            return self.http.get(f"{self.url}/api/tags", timeout=1.5).status_code == 200
        except httpx.HTTPError:
            return False

    def generate(self, system: str, prompt: str, schema: type[T]) -> T:
        messages = [{"role": "system", "content": system}, {"role": "user", "content": prompt}]
        for attempt in (1, 2):
            content = self._chat(messages, schema)
            try:
                return schema.model_validate_json(content)
            except ValidationError as error:
                logger.warning("Ollama output failed validation (attempt %d): %s", attempt, error)
                messages += [
                    {"role": "assistant", "content": content},
                    {"role": "user", "content": f"That JSON did not match the schema: {error}. Reply again with corrected JSON only."},
                ]
        raise ProviderOutputError("The local model's response did not match the expected format.")

    def _chat(self, messages: list[dict], schema: type[BaseModel]) -> str:
        body = {"model": self.model, "messages": messages, "stream": False,
                "format": schema.model_json_schema(), "options": {"temperature": 0}}
        try:
            response = self.http.post(f"{self.url}/api/chat", json=body)
        except httpx.HTTPError as error:
            raise ProviderUnavailable(f"Could not reach Ollama at {self.url}. Is `ollama serve` running?") from error
        if response.status_code == 404:
            raise ProviderUnavailable(f"Ollama does not have the model '{self.model}'. Run `ollama pull {self.model}`.")
        if response.status_code != 200:
            raise ProviderUnavailable(f"Ollama returned an error ({response.status_code}).")
        data = response.json()
        self.last_usage = Usage(data.get("prompt_eval_count", 0), data.get("eval_count", 0))
        return data["message"]["content"]


class ProviderRegistry:
    """Builds providers on demand and reports which ones can be used right now."""

    EXTRACTIVE = "extractive"  # the no-model baseline; see rag.answer_extractive

    OLLAMA_RECHECK_SECONDS = 5

    def __init__(self, settings: Settings):
        self.settings = settings
        self._cache: dict[str, Provider] = {}
        self._ollama_checked_at = 0.0
        self._ollama_ok = False

    def _refresh_env(self) -> None:
        """Pick up an API key added to .env after the server started."""
        if not self.settings.env_file or not self.settings.env_file.exists():
            return
        for key, value in dotenv_values(self.settings.env_file).items():
            if key == "ANTHROPIC_API_KEY" and value and not os.environ.get(key):
                os.environ[key] = value

    DEMO_NOTE = "Not available in the public demo. Run LearnAssist locally to use a model."

    def status(self) -> list[dict]:
        if self.settings.demo_mode:
            # The public demo never calls a model: no one can spend credits through it.
            return [
                {"name": self.EXTRACTIVE, "label": "Extractive baseline (no LLM)", "available": True, "model": None,
                 "generates_study_tools": False, "note": "The public demo answers by quoting the course readings."},
                {"name": "anthropic", "label": "Anthropic API", "available": False,
                 "model": None, "generates_study_tools": True, "note": self.DEMO_NOTE},
                {"name": "ollama", "label": "Local model (Ollama)", "available": False,
                 "model": None, "generates_study_tools": True, "note": self.DEMO_NOTE},
            ]
        self._refresh_env()
        anthropic_ready = bool(os.environ.get("ANTHROPIC_API_KEY")) or "anthropic" in self._cache
        return [
            {"name": self.EXTRACTIVE, "label": "Extractive baseline (no LLM)", "available": True,
             "model": None, "generates_study_tools": False,
             "note": "Quotes the most relevant retrieved sentences. Always available; used as the evaluation baseline."},
            {"name": "anthropic", "label": "Anthropic API", "available": anthropic_ready,
             "model": self.settings.anthropic_model, "generates_study_tools": True,
             "note": None if anthropic_ready else "Add ANTHROPIC_API_KEY to .env. It is picked up without a restart."},
            {"name": "ollama", "label": "Local model (Ollama)", "available": self._ollama_reachable(),
             "model": self.settings.ollama_model, "generates_study_tools": True,
             "note": None if self._ollama_ok else
             f"Run `ollama serve` and `ollama pull {self.settings.ollama_model}`. LearnAssist notices within seconds."},
        ]

    def default_name(self) -> str:
        wanted = self.settings.default_provider
        available = {p["name"] for p in self.status() if p["available"]}
        return wanted if wanted in available else self.EXTRACTIVE

    def get(self, name: str) -> Provider:
        if self.settings.demo_mode:
            raise ProviderUnavailable("The public demo has no language model, so this feature is off here. "
                                      "Run LearnAssist locally with Ollama to use it.")
        if name == self.EXTRACTIVE:
            raise ProviderUnavailable("This needs a language model. Start Ollama or add an Anthropic API key; "
                                      "Settings shows how. No restart needed.")
        if name in self._cache:
            return self._cache[name]
        if name == "anthropic":
            self._refresh_env()
            if not os.environ.get("ANTHROPIC_API_KEY"):
                raise ProviderUnavailable("The Anthropic API is not configured. Add ANTHROPIC_API_KEY to .env (no restart needed).")
            provider = AnthropicProvider(self.settings.anthropic_model, self.settings.llm_timeout_seconds)
        elif name == "ollama":
            provider = OllamaProvider(self.settings.ollama_url, self.settings.ollama_model, self.settings.llm_timeout_seconds)
        else:
            raise ProviderUnavailable(f"Unknown provider '{name}'.")
        self._cache[name] = provider
        return provider

    def register(self, provider: Provider) -> None:
        """Used by tests and the evaluation runner to plug in a specific provider."""
        self._cache[provider.name] = provider

    def _ollama_reachable(self) -> bool:
        if "ollama" in self._cache and not isinstance(self._cache["ollama"], OllamaProvider):
            return True  # a test double
        if time.monotonic() - self._ollama_checked_at > self.OLLAMA_RECHECK_SECONDS:
            probe = OllamaProvider(self.settings.ollama_url, self.settings.ollama_model, 2)
            self._ollama_ok = probe.is_reachable()
            self._ollama_checked_at = time.monotonic()
        return self._ollama_ok
