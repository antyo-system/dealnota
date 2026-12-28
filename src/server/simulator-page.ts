export const SIMULATOR_PAGE = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>DealNota Simulator</title>
  <style>
    body { font-family: sans-serif; margin: 0; background: #ece5dd; }
    main { max-width: 480px; margin: 0 auto; min-height: 100vh; background: #efeae2; display: flex; flex-direction: column; }
    header { background: #075e54; color: white; padding: 16px; }
    #log { flex: 1; padding: 16px; display: flex; flex-direction: column; gap: 8px; }
    .bubble { max-width: 85%; padding: 10px 12px; border-radius: 10px; white-space: pre-wrap; }
    .seller { align-self: flex-end; background: #dcf8c6; }
    .bot { align-self: flex-start; background: white; }
    form { display: flex; gap: 8px; padding: 12px; background: #f0f0f0; }
    input { flex: 1; padding: 10px; }
    button { padding: 10px 14px; }
    a { color: #075e54; }
  </style>
</head>
<body>
  <main>
    <header>DealNota Simulator · Phase 0</header>
    <div id="log"></div>
    <form id="chat">
      <input id="text" autocomplete="off" placeholder="Forward pesanan atau ketik OK" />
      <button type="submit">Kirim</button>
    </form>
  </main>
  <script>
    const log = document.getElementById("log");
    const form = document.getElementById("chat");
    const input = document.getElementById("text");
    function add(text, who) {
      const div = document.createElement("div");
      div.className = "bubble " + who;
      div.textContent = text;
      log.appendChild(div);
    }
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      add(text, "seller");
      input.value = "";
      const response = await fetch("/api/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text })
      });
      const data = await response.json();
      if (data.pending) {
        setTimeout(async () => {
          const flushed = await fetch("/api/simulate/flush", { method: "POST" });
          const draft = await flushed.json();
          if (draft.reply) add(draft.reply, "bot");
        }, data.flushAfterMs || 10000);
        return;
      }
      if (data.reply) add(data.reply, "bot");
      if (data.pdfUrl) {
        const link = document.createElement("a");
        link.href = data.pdfUrl;
        link.textContent = "Unduh PDF nota";
        log.appendChild(link);
      }
    });
  </script>
</body>
</html>`;
