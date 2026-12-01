(() => {
  "use strict";

  /* 
     CONFIG
     - mock: false -> faz POST em apiUrl com { prompt, history }
                      e espera { "reply": "texto" } de volta
                      (ou { "error": "mensagem" } com status de erro)
       "history" são as mensagens anteriores da conversa, no formato
       [{ role: "user" | "assistant", content: "..." }], para a IA
       lembrar do contexto. Se o back-end não precisar, é só ignorar.
     - mock: true  -> respostas de exemplo (para testar só o layout)
*/
  const CONFIG = {
    apiUrl: "/ask",
    mock: false,
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const app = $("#app");
  const hero = $("#hero");
  const stage = $("#stage");
  const box = $("#ai-box");
  const form = $("#ai-form");
  const input = $("#prompt-box");
  const sendBtn = $("#send-btn");
  const newBtn = $("#new-chat");

  const reduceMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;

  const history = []; // conversa completa, na ordem
  let busy = false;

  /* ---------- Markdown simples (seguro: escapa HTML primeiro) ---------- */
  const escapeHtml = (s) =>
    s.replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );

  function inline(s) {
    return escapeHtml(s)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  }

  function renderText(text) {
    return text
      .trim()
      .split(/\n{2,}/)
      .filter(Boolean)
      .map((block) => {
        const lines = block.split("\n");
        if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
          const items = lines
            .map((l) => `<li>${inline(l.replace(/^\s*[-*]\s+/, ""))}</li>`)
            .join("");
          return `<ul>${items}</ul>`;
        }
        return `<p>${lines.map(inline).join("<br>")}</p>`;
      })
      .join("");
  }

  function codeBlock(code, lang) {
    return (
      `<div class="codeblock">` +
      `<header><span>${escapeHtml(lang || "código")}</span>` +
      `<button type="button" class="mini-btn" data-action="copy-code">Copiar</button></header>` +
      `<pre><code>${escapeHtml(code)}</code></pre>` +
      `</div>`
    );
  }

  function renderMarkdown(src) {
    // fecha um bloco de código ainda aberto (acontece durante a digitação)
    if ((src.match(/```/g) || []).length % 2 === 1) src += "\n```";

    return src
      .split("```")
      .map((part, i) => {
        if (i % 2 === 0) return renderText(part);
        const nl = part.indexOf("\n");
        const lang = nl === -1 ? "" : part.slice(0, nl).trim();
        const code = nl === -1 ? part : part.slice(nl + 1);
        return codeBlock(code.replace(/\n$/, ""), lang);
      })
      .join("");
  }

  /* ---------- Mensagens na tela ---------- */
  function scrollToBottom(smooth = true) {
    stage.scrollTo({
      top: stage.scrollHeight,
      behavior: smooth && !reduceMotion ? "smooth" : "auto",
    });
  }

  function addUserMessage(text) {
    const el = document.createElement("div");
    el.className = "msg user";
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    bubble.textContent = text; // textContent: nada de HTML do usuário
    el.appendChild(bubble);
    box.appendChild(el);
    scrollToBottom();
  }

  function addAiMessage() {
    const el = document.createElement("div");
    el.className = "msg ai";
    el.innerHTML =
      `<span class="orb orb-sm thinking" aria-hidden="true"></span>` +
      `<div class="body"><div class="text">` +
      `<span class="thinking-label">Pensando<span class="dots"><span></span><span></span><span></span></span></span>` +
      `</div></div>`;
    box.appendChild(el);
    scrollToBottom();
    return el;
  }

  // Efeito de digitação: revela a resposta aos poucos
  function typeOut(el, fullText) {
    const textEl = $(".text", el);

    if (reduceMotion) {
      textEl.innerHTML = renderMarkdown(fullText);
      scrollToBottom(false);
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      let i = 0;
      // respostas longas aceleram para não demorar demais
      const step = Math.max(2, Math.ceil(fullText.length / 220));

      function tick() {
        // só acompanha a rolagem se a pessoa estiver perto do fim
        const nearBottom =
          stage.scrollHeight - stage.scrollTop - stage.clientHeight < 120;

        i = Math.min(fullText.length, i + step);
        textEl.innerHTML = renderMarkdown(fullText.slice(0, i));
        if (nearBottom) scrollToBottom(false);

        if (i < fullText.length) requestAnimationFrame(tick);
        else resolve();
      }
      tick();
    });
  }

  function addActions(el, raw) {
    el._raw = raw;
    const bar = document.createElement("div");
    bar.className = "actions";
    bar.innerHTML =
      `<button type="button" class="mini-btn" data-action="copy">Copiar resposta</button>` +
      `<button type="button" class="mini-btn" data-action="regenerate">Gerar novamente</button>`;
    $(".body", el).appendChild(bar);
  }

  function showError(el, message) {
    el.classList.add("error");
    $(".orb", el).classList.remove("thinking");
    $(".text", el).innerHTML =
      `<p>${escapeHtml(message || "Não consegui responder agora.")}</p>` +
      `<button type="button" class="ghost-btn" data-action="regenerate">Tentar novamente</button>`;
  }

  /* ---------- Comunicação com a IA ---------- */
  async function askAI(prompt, previous) {
    if (CONFIG.mock) return mockReply(prompt, previous);

    let res;
    try {
      res = await fetch(CONFIG.apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, history: previous }),
      });
    } catch {
      throw new Error("Erro de conexão");
    }

    // se o servidor não devolver JSON, usa um objeto vazio
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      throw new Error("Erro: " + (data.error || "Ocorreu algum erro"));
    }
    if (!data.reply) throw new Error("Resposta vazia");
    return data.reply;
  }

  function mockReply(prompt, previous) {
    const FENCE = "`".repeat(3);
    const text =
      `Esta é uma resposta de exemplo, enquanto o back-end não está conectado.\n\n` +
      `Você perguntou: **${prompt}**\n` +
      `Mensagens anteriores nesta conversa: **${previous.length}**\n\n` +
      `Exemplo de código:\n\n${FENCE}python\nprint("olá, mundo")\n${FENCE}\n\n` +
      `Quando sua API estiver pronta, troque \`mock\` para \`false\` em \`CONFIG\`.`;

    return wait(900 + Math.random() * 700).then(() => text);
  }

  /* ---------- Fluxo principal ---------- */
  function updateSendState() {
    sendBtn.disabled = busy || !input.value.trim();
  }

  function setBusy(value) {
    busy = value;
    app.classList.toggle("busy", value);
    updateSendState();
  }

  async function enterChat() {
    if (app.dataset.state === "chat") return;
    if (!reduceMotion) {
      hero.classList.add("leaving");
      await wait(180);
    }
    app.dataset.state = "chat";
    hero.classList.remove("leaving");
    newBtn.hidden = false;
  }

  // Gera a resposta para a última mensagem do usuário no histórico
  async function respond() {
    const prompt = history[history.length - 1].content;
    const previous = history.slice(0, -1);

    // só a última resposta pode ser gerada de novo
    box
      .querySelectorAll('[data-action="regenerate"]')
      .forEach((btn) => btn.remove());

    const aiEl = addAiMessage();

    try {
      const reply = await askAI(prompt, previous);
      $(".orb", aiEl).classList.remove("thinking");
      await typeOut(aiEl, reply);
      addActions(aiEl, reply);
      history.push({ role: "assistant", content: reply });
    } catch (err) {
      console.error(err);
      showError(aiEl, err.message);
    } finally {
      setBusy(false);
      input.focus();
    }
  }

  async function sendMessage(text) {
    text = text.trim();
    if (!text || busy) return;

    setBusy(true);
    await enterChat();

    // pergunta anterior que ficou sem resposta (erro): não entra no contexto
    if (history.at(-1)?.role === "user") history.pop();

    addUserMessage(text);
    history.push({ role: "user", content: text });
    await respond();
  }

  async function regenerate(aiEl) {
    if (busy) return;
    setBusy(true);

    if (history.at(-1)?.role === "assistant") history.pop();
    aiEl.remove();
    await respond();
  }

  /* ---------- Eventos ---------- */
  function autoResize() {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 160) + "px";
  }

  input.addEventListener("input", () => {
    autoResize();
    updateSendState();
  });

  // Enter envia, Shift+Enter quebra a linha
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = input.value;
    if (!text.trim() || busy) return;
    input.value = "";
    autoResize();
    updateSendState();
    sendMessage(text);
  });

  newBtn.addEventListener("click", () => {
    if (busy) return;
    box.innerHTML = "";
    history.length = 0;
    app.dataset.state = "empty";
    newBtn.hidden = true;
    input.focus();
  });

  // Botões dentro das mensagens (copiar / gerar novamente)
  function flash(btn, label) {
    btn.dataset.label = btn.dataset.label || btn.textContent;
    btn.textContent = label;
    setTimeout(() => (btn.textContent = btn.dataset.label), 1400);
  }

  box.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const { action } = btn.dataset;

    if (action === "copy" || action === "copy-code") {
      const text =
        action === "copy"
          ? btn.closest(".msg")._raw
          : $("code", btn.closest(".codeblock")).textContent;
      try {
        await navigator.clipboard.writeText(text);
        flash(btn, "Copiado!");
      } catch {
        flash(btn, "Não foi possível copiar");
      }
    } else if (action === "regenerate") {
      regenerate(btn.closest(".msg"));
    }
  });

  /* ---------- Início ---------- */
  updateSendState();
  input.focus();
})();
