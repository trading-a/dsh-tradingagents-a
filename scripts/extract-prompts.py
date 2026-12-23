"""Extract the Apache-2.0 prompt registry into a JSON baseline.

Run from the TradingAgents-A checkout:
  venv/Scripts/python.exe plugins/dsh-tradingagents-a/scripts/extract-prompts.py
"""
import importlib.util
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[3]
SOURCE = ROOT / "tradingagents" / "agents" / "prompt_registry.py"
OUTPUT = ROOT / "plugins" / "dsh-tradingagents-a" / "src" / "original-prompts.json"


def main() -> None:
    spec = importlib.util.spec_from_file_location("prompt_registry", SOURCE)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    payload = {
        "source": "tradingagents/agents/prompt_registry.py",
        "sourceCommit": "b03da1cb41f275bd3d9b67fecc7f47c1bccfc231",
        "license": "Apache-2.0",
        "templates": module.AGENT_PROMPTS,
        "required": {k: sorted(v) for k, v in module.AGENT_REQUIRED_PLACEHOLDERS.items()},
        "meta": module.AGENT_META,
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    for key, value in module.AGENT_PROMPTS.items():
        print(key, len(value), sorted(module.AGENT_REQUIRED_PLACEHOLDERS.get(key, set())))


if __name__ == "__main__":
    main()
