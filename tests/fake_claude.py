"""Finto Claude Code per i test: legge il prompt da stdin ed emette eventi stream-json come quello vero."""
import json
import sys

prompt = sys.stdin.read()
args = sys.argv[1:]
session = "sess-test-123"


def emit(obj):
    print(json.dumps(obj), flush=True)


emit({"type": "system", "subtype": "init", "session_id": session, "model": "finto"})
emit({"type": "stream_event", "session_id": session, "parent_tool_use_id": None,
      "event": {"type": "message_start"}})
emit({"type": "assistant", "session_id": session, "parent_tool_use_id": None,
      "message": {"content": [{"type": "tool_use", "name": "WebSearch", "input": {"query": "nicchie fitness"}}]}})
for piece in ["Ciao! Ho ricevuto: ", prompt.strip()[:60]]:
    emit({"type": "stream_event", "session_id": session, "parent_tool_use_id": None,
          "event": {"type": "content_block_delta", "delta": {"type": "text_delta", "text": piece}}})
text = f"Ciao! Ho ricevuto: {prompt.strip()[:60]}\n\n[[VOCE: Fatto, ho ricevuto il messaggio.]]"
emit({"type": "assistant", "session_id": session, "parent_tool_use_id": None,
      "message": {"content": [{"type": "text", "text": text}]}})
if "simula-login" in prompt:
    emit({"type": "result", "subtype": "success", "is_error": True, "session_id": session,
          "result": "Authentication error · This may be a temporary network issue, please try again"})
    sys.exit(1)
denials = []
if "comando" in prompt:
    denials = [{"tool_name": "Bash", "tool_input": {"command": "python render.py"}}]
emit({"type": "result", "subtype": "success", "is_error": False, "result": text, "session_id": session,
      "permission_denials": denials, "total_cost_usd": 0, "num_turns": 1, "duration_ms": 10,
      "_args": args})
