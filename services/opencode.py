from __future__ import annotations

import re
import shutil
import subprocess

OPENCODE = shutil.which("opencode")

# Limites para o histórico não ficar enorme (e lento) a cada pergunta.
MAX_HISTORY_MESSAGES = 20
MAX_HISTORY_CHARS = 30_000

# Códigos de cor do terminal (ex.: \x1b[32m) que podem vir na saída do opencode
ANSI_RE = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")


def build_prompt(user_prompt: str, history: list | None = None) -> str:
    """Monta o texto enviado ao opencode, incluindo o contexto da conversa.

    history: [{"role": "user" | "assistant", "content": "..."}], sem a
    pergunta atual (ela vem em user_prompt).
    """
    if not isinstance(history, list) or not history:
        return user_prompt

    lines = []
    total = 0

    # Do mais recente para o mais antigo; para quando passar do limite.
    for msg in reversed(history[-MAX_HISTORY_MESSAGES:]):
        if not isinstance(msg, dict):
            continue
        content = msg.get("content")
        if not isinstance(content, str) or not content.strip():
            continue

        speaker = "Usuário" if msg.get("role") == "user" else "Assistente"
        line = f"{speaker}: {content.strip()}"

        total += len(line)
        if total > MAX_HISTORY_CHARS:
            break
        lines.append(line)

    if not lines:
        return user_prompt

    lines.reverse()  # volta para a ordem cronológica
    conversation = "\n\n".join(lines)

    return (
        "Esta é a conversa até agora:\n\n"
        f"{conversation}\n\n"
        "Responda à nova mensagem abaixo levando o contexto em conta.\n\n"
        f"Usuário: {user_prompt}"
    )


def ask_opencode(user_prompt: str, history: list | None = None) -> str:
    if not OPENCODE:
        raise RuntimeError("opencode não encontrado no PATH")

    prompt = build_prompt(user_prompt, history)

    try:
        # O prompt vai pela entrada padrão (stdin), não como argumento:
        # argumentos com quebras de linha são cortados no Windows e
        # caracteres especiais podem ser mal interpretados pelo sistema.
        result = subprocess.run(
            [OPENCODE, "run"],
            input=prompt,
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=300,
        )
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError("A IA demorou demais para responder. Tente de novo.") from exc

    if result.returncode != 0:
        error = ANSI_RE.sub("", result.stderr).strip()
        raise RuntimeError(error or "Falha ao executar o opencode")

    return ANSI_RE.sub("", result.stdout).strip()


if __name__ == "__main__":
    print(ask_opencode("Diga me olá em uma frase"))
