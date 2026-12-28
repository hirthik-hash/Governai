"""Defaults that must agree across the code, the example settings and the Docker setup, and an AI client that does
not depend on the proxy settings of the machine it runs on."""

import re
from pathlib import Path

import pytest

from ai.ollama_client import OllamaClient

BACKEND = Path(__file__).resolve().parents[1]
REPOSITORY = BACKEND.parent


class TestTheModelNameAgreesEverywhere:
    def _code_default(self) -> str:
        text = (BACKEND / "core" / "config.py").read_text(encoding="utf-8")
        match = re.search(r'ollama_model:\s*str\s*=\s*"([^"]+)"', text)
        assert match, "the default model was not found in core/config.py"
        return match.group(1)

    def test_the_example_settings_file_names_the_same_model(self):
        text = (BACKEND / ".env.example").read_text(encoding="utf-8")
        match = re.search(r"^OLLAMA_MODEL=(\S+)", text, re.MULTILINE)
        assert match, "OLLAMA_MODEL is missing from backend/.env.example"
        assert match.group(1) == self._code_default()

    def test_the_docker_setup_defaults_to_the_same_model(self):
        text = (REPOSITORY / "deploy" / "docker-compose.yml").read_text(encoding="utf-8")
        match = re.search(r"OLLAMA_MODEL:\s*\$\{OLLAMA_MODEL:-([^}]+)\}", text)
        assert match, "the OLLAMA_MODEL default was not found in deploy/docker-compose.yml"
        assert match.group(1) == self._code_default()


class TestTheAiClientIgnoresTheMachinesProxySettings:
    @pytest.mark.parametrize(
        "no_proxy",
        ["localhost,127.0.0.1", "localhost,127.0.0.1,::1", "localhost,[::1]", "[::1]"],
    )
    def test_building_the_client_does_not_fail_because_of_proxy_variables(self, monkeypatch, no_proxy):
        for name in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"):
            monkeypatch.setenv(name, "http://proxy.invalid:3128")
        monkeypatch.setenv("NO_PROXY", no_proxy)
        monkeypatch.setenv("no_proxy", no_proxy)
        client = OllamaClient("http://localhost:11434", "mistral:7b-instruct")
        assert client is not None