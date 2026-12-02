(() => {
  const C = window.SURPRISE_CONFIG;
  // Versienummer: bij elke publicatie ophogen. Staat klein op het beginscherm en onderaan de pagina.
  const VERSIE = "versie 40 · 2 dec 21:40";
  document.querySelectorAll(".versie").forEach((el) => (el.textContent = VERSIE));
  const $ = (s) => document.querySelector(s);
  const STORE = "sint-surprise-v1";

  const LEVELS = [
    { id: 1, titel: "GTA", icon: "🚗" },
    { id: 2, titel: "Rap", icon: "🎤" },
    { id: 3, titel: "Piet?!", icon: "🤷" },
    { id: 4, titel: "Briefje", icon: "✉️" },
    { id: 5, titel: "Fortnite", icon: "🪂" },
  ];

  // ---------------- voortgang ----------------
  // Bij elk laden van de site begint alles opnieuw (geen opgeslagen voortgang).
  let done = [];
  try { localStorage.removeItem(STORE); } catch {}
  function load() {
    try { return JSON.parse(localStorage.getItem(STORE)) || []; } catch { return []; }
  }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(done)); } catch {}
  }
  const isDone = (id) => done.includes(id);
  // Testmodus (alleen voor de maker): adres eindigt op ?test -> alle vakjes open + knop Skip
  const TEST = new URLSearchParams(location.search).has("test");
  const isUnlocked = (id) => TEST || id === 1 || isDone(id - 1);

  // ---------------- brug naar Godot (iframe) ----------------
  const frame = $("#game");
  const pending = [];
  let gameReady = false;
  function g(cmd, arg = "") {
    if (gameReady) send(cmd, arg); else pending.push([cmd, arg]);
  }
  function send(cmd, arg) {
    try { frame.contentWindow.godot_bridge(cmd, String(arg)); } catch (e) { /* game niet geladen */ }
  }
  function watchGame() {
    const t = setInterval(() => {
      try {
        if (frame.contentWindow && frame.contentWindow.godot_heads_ready) {
          gameReady = true; clearInterval(t);
          while (pending.length) send(...pending.shift());
          if (!lastScene) setTimeout(playIntro, 1200);
        }
      } catch {}
    }, 250);
  }
  const sint = (text, sec = 3.5, mouth = -1) => g("sint_talk", `${text}|${mouth}|${sec}`);
  const lars = (text, sec = 3.0, mouth = -1) => g("lars_talk", `${text}|${mouth}|${sec}`);
  // Straf bij een fout antwoord: tik met de staf (Sint zegt er iets bij) of scheet (alleen het geluid, geen tekst)
  function punish(say) {
    const kind = Math.random() < 0.5 ? "tik" : "scheet";
    if (kind === "tik" && say) say();
    else hideBubbles();
    g("punish", kind);
    return kind;
  }
  const roast = () => C.roasts[Math.floor(Math.random() * C.roasts.length)];

  // ---------------- ingesproken stemmen (audio/stem/manifest.json) ----------------
  let VOICES = {};
  const VOICE_AUDIO = {};   // reserve: gewone audio-elementen
  const VOICE_BUF = {};     // opnames helemaal in het geheugen (Web Audio): starten zonder vertraging
  const AC = window.AudioContext || window.webkitAudioContext;
  const actx = AC ? new AC() : null;   // start "suspended"; wordt aangezet bij de klik op Start
  fetch("audio/stem/manifest.json", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : {})).then(async (m) => {
      VOICES = m || {};
      const entries = Object.entries(VOICES);
      for (const [k, v] of entries) {
        const a = new Audio("audio/stem/" + v.file + "?k=38");
        a.preload = "auto";
        VOICE_AUDIO[k] = a;
      }
      if (!actx) return;
      // de openingszinnen eerst, dan de rest; 4 tegelijk downloaden en klaarzetten
      const introKeys = new Set(C.intro.map(([who, text]) => VOICE.key(who, text)));
      entries.sort((x, y) => (introKeys.has(y[0]) ? 1 : 0) - (introKeys.has(x[0]) ? 1 : 0));
      let i = 0;
      const worker = async () => {
        while (i < entries.length) {
          const [k, v] = entries[i++];
          try {
            const buf = await (await fetch("audio/stem/" + v.file + "?k=38")).arrayBuffer();
            VOICE_BUF[k] = await new Promise((res, rej) => actx.decodeAudioData(buf, res, rej));
          } catch {}
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
    }).catch(() => {});
  const voiceFor = (who, text) => VOICES[VOICE.key(who, text)];
  // Godot vraagt dit: is de zin ingesproken? Dan wacht de mond op het echte geluid.
  window.hasVoice = (who, text) => !!voiceFor(who === "lars" ? "lars" : "sint", text);
  // Godot vraagt dit om te weten wanneer de volgende mag praten (duur opname + apparaatvertraging)
  window.voiceDur = (who, text) => {
    const v = voiceFor(who === "lars" ? "lars" : "sint", text);
    return v ? v.dur + Math.max(0, devLag() + stemOffset / 1000) : 0;
  };
  const playing = { sint: null, lars: null };
  // Vertraging van het apparaat: Android/Smart View/bluetooth laten het geluid later horen dan het start.
  // Mond + ballon wachten even lang. Extra bijstellen kan in de testmodus (onthouden op dit toestel).
  const OFFSET_KEY = "surprise_stem_offset2";
  let stemOffset = 0;
  try { stemOffset = +localStorage.getItem(OFFSET_KEY) || 0; } catch {}
  const devLag = () => (actx ? (actx.outputLatency || 0) + (actx.baseLatency || 0) : 0);
  let lastLag = 0, lastPath = "-";
  function speakVoice(who, text) {
    const k = VOICE.key(who, text), v = VOICES[k];
    if (!v) return 0;
    try { if (playing[who]) playing[who].pause(); } catch {}
    // snelste weg: opname staat al in het geheugen -> meteen afspelen, mond tegelijk
    if (actx && VOICE_BUF[k] && actx.state === "running") {
      const src = actx.createBufferSource();
      src.buffer = VOICE_BUF[k];
      src.connect(actx.destination);
      const lag = devLag() + stemOffset / 1000;
      // negatieve bijstelling = geluid later starten i.p.v. de mond
      src.start(lag < 0 ? actx.currentTime - lag : 0);
      playing[who] = { pause: () => { try { src.stop(); } catch {} } };
      const d = VOICE_BUF[k].duration;
      lastLag = Math.max(0, lag); lastPath = "geheugen";
      if (lastLag > 0.01) setTimeout(() => g("mouth", `${who}|${d}`), lastLag * 1000);
      else g("mouth", `${who}|${d}`);
      showDiag();
      return v.dur + lastLag;
    }
    const a = VOICE_AUDIO[k] || new Audio("audio/stem/" + v.file + "?k=38");
    playing[who] = a;
    let started = false;
    const lag = Math.max(0, devLag() + stemOffset / 1000);
    lastLag = 0; lastPath = "normaal";   // ballon meteen; mond wacht op het geluid
    const go = () => {   // mond start pas als het geluid echt speelt, en duurt even lang als de rest van de opname
      if (started) return; started = true;
      const rest = Math.max(0.3, v.dur - (a.currentTime || 0));
      setTimeout(() => g("mouth", `${who}|${rest}`), lag * 1000);
    };
    showDiag();
    a.addEventListener("playing", go, { once: true });
    try { a.currentTime = 0; } catch {}
    a.play().catch(go);   // geluid geblokkeerd: dan toch de mond laten bewegen
    return v.dur;
  }

  // testmodus: regelaar voor de stem-vertraging + info
  let diagEl = null;
  function showDiag() {
    if (!diagEl) return;
    diagEl.querySelector(".off").textContent = (stemOffset > 0 ? "+" : "") + stemOffset + " ms";
    diagEl.querySelector(".inf").textContent =
      `apparaat ${Math.round(devLag() * 1000)} ms · laatste: ${lastPath}` + (actx ? ` (${actx.state})` : "");
  }
  if (TEST) {
    diagEl = document.createElement("div");
    diagEl.style.cssText = "position:fixed;left:6px;bottom:6px;z-index:9999;background:rgba(0,0,0,.75);color:#fff;" +
      "font:13px/1.3 sans-serif;padding:6px 8px;border-radius:8px;display:flex;gap:6px;align-items:center;flex-wrap:wrap;max-width:95vw";
    diagEl.innerHTML = '<span>Mond later:</span><button class="m">−</button><b class="off"></b><button class="p">+</button>' +
      '<button class="t">test</button><small class="inf" style="opacity:.8;width:100%"></small>';
    diagEl.querySelectorAll("button").forEach((b) => (b.style.cssText = "font-size:16px;min-width:34px;padding:2px 6px"));
    const setOff = (d) => {
      stemOffset = Math.max(-500, Math.min(1500, stemOffset + d));
      try { localStorage.setItem(OFFSET_KEY, String(stemOffset)); } catch {}
      showDiag();
    };
    diagEl.querySelector(".m").onclick = () => setOff(-50);
    diagEl.querySelector(".p").onclick = () => setOff(50);
    diagEl.querySelector(".t").onclick = () => { const l = C.intro && C.intro[0]; if (l) sint(wrap(l[1]), l[2]); };
    document.body.appendChild(diagEl);
    showDiag();
  }

  // ---------------- scènes (dialogen) + herhaal ----------------
  let sceneTimers = [];
  let lastScene = null;
  let currentLevel = null;
  function cancelScene() { sceneTimers.forEach(clearTimeout); sceneTimers = []; }
  let sceneEndAt = 0;   // tijdstip (ms) waarop de lopende dialoog klaar is
  function playScene(lines) {
    cancelScene();
    lastScene = lines;
    let t = 0;
    for (const [who, text, sec, pose] of lines) {
      const v = voiceFor(who, text);
      const len = v ? Math.max(sec, v.dur + 0.4) : sec;
      sceneTimers.push(setTimeout(() => {
        (who === "lars" ? lars : sint)(wrap(text), len);
        if (pose) g("pose", `${who}|${pose}|${len}`);
      }, t * 1000));
      t += len + 0.7;
    }
    sceneEndAt = Date.now() + Math.max(0, t - 0.7) * 1000;
  }
  function playIntro() {
    const next = LEVELS.find((l) => !isDone(l.id));
    if (done.length === 0) playScene(C.intro);
    else if (next) playScene([["sint", `Welkom terug, ${C.naam}! Op naar vakje ${next.id}.`, 4]]);
  }

  async function startGame() {
    try {
      const r = await fetch("game/index.html", { method: "HEAD", cache: "no-store" });
      if (!r.ok) throw 0;
      frame.src = "game/index.html";
      watchGame();
    } catch {
      $("#stageFallback").hidden = false;
    }
  }

  // ---------------- UI ----------------
  function renderBoard() {
    const board = $("#board");
    board.innerHTML = "";
    const current = LEVELS.find((l) => !isDone(l.id));
    for (const l of LEVELS) {
      const b = document.createElement("button");
      const locked = !isUnlocked(l.id);
      b.className = "tile" + (locked ? " locked" : "") + (isDone(l.id) ? " done" : "") +
        (current && current.id === l.id ? " current" : "");
      b.disabled = locked;
      b.innerHTML = `<span class="lint"></span><span class="num">${isDone(l.id) ? "✓" : locked ? "🔒" : l.id}</span><span class="lbl">${l.icon} ${l.titel}</span>`;
      b.addEventListener("click", () => openLevel(l.id));
      board.appendChild(b);
    }
    $("#progressText").textContent = `${done.length} / 5`;
    $("#progressBar").style.width = `${done.length * 20}%`;
  }

  function openPanel(html) {
    $("#panelBody").innerHTML = html;
    $("#panel").hidden = false;
    document.body.classList.add("has-panel");
    $("#panel").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function closePanel() {
    stopRap();
    currentLevel = null;
    $("#panel").hidden = true;
    document.body.classList.remove("has-panel");
  }

  function complete(id) {
    currentLevel = null;
    if (!isDone(id)) { done.push(id); save(); }
    renderBoard();
    if (done.length === 5) { cancelScene(); closePanel(); win(); }   // laatste opdracht: meteen naar de eindpagina
    else {
      g("level_complete", id);
      openPanel(`<h3>Vakje ${id} is open! 🎉</h3><p>De Sint is (een beetje) onder de indruk. Op naar vakje ${id + 1}.</p>
        <div class="actions"><button class="btn btn-gold" id="nextBtn">Volgende opdracht</button></div>`);
      $("#nextBtn").onclick = () => openLevel(id + 1);
    }
  }

  function openLevel(id) {
    if (!isUnlocked(id)) return;
    if (!bgStarted) { bgStarted = true; bg.play().catch(() => {}); }   // beat begint bij de eerste opdracht
    stopRap();
    currentLevel = id;
    playScene(C.levelIntro[id]);
    ({ 1: () => quiz(1, "GTA", "GTA ken jij als je broekzak? Bewijs het maar.", C.gta),
       2: rap,
       3: jargon,
       4: briefje,
       5: () => quiz(5, "Fortnite", "Laatste onderdeel! Fortnite is jouw wereld… toch?", C.fortnite) })[id]();
  }

  // ---------------- Level 1 + 5: quiz ----------------
  function quiz(id, titel, intro, vragen) {
    let i = 0, fouten = 0;
    const show = () => {
      const v = vragen[i];
      openPanel(`<p class="step">Opdracht ${id} · vraag ${i + 1} van ${vragen.length}</p>
        <h3>${titel}</h3><p>${intro}</p>
        <div class="quiz-q">${v.q}</div>
        <div class="options">${v.a.map((a, n) => `<button class="opt" data-n="${n}">${a}</button>`).join("")}</div>
        <div class="feedback" id="fb"></div>`);
      document.querySelectorAll(".opt").forEach((b) => b.addEventListener("click", () => answer(b)));
    };
    const answer = (b) => {
      const v = vragen[i], n = +b.dataset.n, fb = $("#fb");
      if (n === v.ok) {
        b.classList.add("right");
        fb.className = "feedback good"; fb.textContent = "Goed!";
        // eigen geluid bij deze vraag (config: sfx), anders de gewone ping
        if (v.sfx && SFX[v.sfx]) playSfx(v.sfx);
        else ping();
        document.querySelectorAll(".opt").forEach((o) => (o.disabled = true));
        g("sint_nod");
        setTimeout(() => { i++; i < vragen.length ? show() : complete(id); }, 900);
      } else {
        fouten++; cancelScene();
        b.classList.add("wrong"); b.disabled = true;
        fb.className = "feedback bad"; fb.textContent = "Fout… probeer het nog eens.";
        const straf = punish(() => sint(roast(), 3.5));
        if (fouten === 3 && straf === "tik") setTimeout(() => lars("Wacht even...\ndat wist ik\necht wel...", 2.5), 700);
      }
    };
    show();
  }

  // ---------------- Level 2: rap ----------------
  let rapTimer = null;
  const audio = $("#rapAudio");
  // ---------------- achtergrondbeat (zacht, in een lus) ----------------
  const BG_VOL = 0.12;
  const bg = new Audio("audio/beat.mp3");
  bg.loop = true; bg.volume = 0; bg.preload = "auto";
  let bgFade = null;
  let fadeBg = function (to, ms = 1200) {
    clearInterval(bgFade);
    if (to > 0 && bg.paused) bg.play().catch(() => {});
    const from = bg.volume, steps = Math.max(1, Math.round(ms / 50)); let i = 0;
    bgFade = setInterval(() => {
      i++; bg.volume = Math.max(0, Math.min(1, from + (to - from) * (i / steps)));
      if (i >= steps) { clearInterval(bgFade); if (to === 0) bg.pause(); }
    }, 50);
  };

  // Wordt er op de inspreekpagina (ander tabblad) opgenomen? Dan even de beat stil, anders komt hij in de opname.
  let bgStarted = false;
  let recorderSeen = 0;
  const recorderOpen = () => Date.now() - recorderSeen < 5000;
  try {
    const bc = new BroadcastChannel("sint-surprise");
    bc.onmessage = (e) => {
      // alleen stil terwijl er echt een zin wordt opgenomen
      if (e.data === "recording") { if (!recorderOpen()) _fadeBg(0, 300); recorderSeen = Date.now(); }
      if (e.data === "recording-done") { recorderSeen = 0; if (bgStarted && !rapPlaying) _fadeBg(BG_VOL, 1500); }
    };
  } catch {}
  const _fadeBg = fadeBg;
  fadeBg = (to, ms) => _fadeBg(recorderOpen() || !bgStarted ? 0 : to, ms);

  let rapPlaying = false;
  let larsTalk = null;
  let skipToLars = null;
  let prisjTimer = null;    // prisjadka van Lars, 10 s na het begin van zijn rap   // testmodus: rap van de Sint overslaan
  function stopRap() {
    clearInterval(rapTimer); rapTimer = null;
    clearTimeout(prisjTimer); prisjTimer = null;
    if (larsTalk) { clearInterval(larsTalk); larsTalk = null; g("rap_move", "lars|0"); }
    audio.pause();
    if (rapPlaying) { rapPlaying = false; g("rap_stop"); }
    fadeBg(BG_VOL, 2000);   // na de rap van de Sint komt de beat weer terug
  }
  function rap() {
    openPanel(`<p class="step">Opdracht 2 · rap battle</p><h3>Sint vs ${C.naam}</h3>
      <p>Allebei een disrap. Eerst wordt er geloot wie mag beginnen.</p>
      <div class="toss" id="toss"><span id="tossName">?</span></div>
      <div class="actions"><button class="btn btn-gold" id="tossBtn">🎲 Loot wie begint</button></div>
      <div id="rapSint" hidden>
        <p class="step">Ronde 1 · de Sint</p>
        <div class="actions"><button class="btn btn-red" id="playRap">▶ Sint, drop de beat</button></div>
        <p class="rap-now" id="rapNow" hidden>🎵 De Sint rapt… luister goed.</p>
      </div>
      <div id="rapLars" hidden>
        <p class="step">Ronde 2 · ${C.naam}</p>
        <p><b>Jouw beurt, ${C.naam}!</b> Geef de Sint een disrap terug. Druk op <b>Klaar</b> als je klaar bent.</p>
        <div class="actions"><button class="btn btn-red" id="larsStart">🎤 Ik ga rappen</button>
        <button class="btn btn-gold" id="larsKlaar" hidden>Klaar! 🎤⬇</button></div>
      </div>`);

    // loten kan pas als de Sint en Lars uitgepraat zijn (anders praten ze door het loten heen)
    const waitTalk = sceneEndAt - Date.now();
    if (waitTalk > 0) {
      $("#tossBtn").disabled = true;
      setTimeout(() => { const b = $("#tossBtn"); if (b) b.disabled = false; }, waitTalk);
    }
    // loting: draait tussen Sint en Lars, maar... de Sint wint altijd
    $("#tossBtn").onclick = () => {
      $("#tossBtn").disabled = true;
      cancelScene(); hideBubbles();
      const names = ["Sint", C.naam]; let n = 0, delay = 70;
      const spin = () => {
        $("#tossName").textContent = names[n++ % 2];
        radTick();
        delay *= 1.13;
        if (delay < 420 || n % 2 === 1) setTimeout(spin, delay);
        else {
          $("#tossName").textContent = "Sint";
          $("#toss").classList.add("won");
          radTick(); setTimeout(ping, 120);
          playScene([["sint", "Ha! De Sint begint. Natuurlijk.", 3.2],
                     ["lars", "Dat is doorgestoken kaart!", 3.0],
                     ["sint", "Stil jij. Beatmaster Piet, drop die beat!", 3.5]]);
          setTimeout(() => { $("#rapSint").hidden = false; $("#tossBtn").closest(".actions").hidden = true;
                             $("#rapSint").scrollIntoView({ behavior: "smooth", block: "start" }); }, 1200);
        }
      };
      spin();
    };

    const sintDone = () => {
      stopRap();
      $("#rapNow").hidden = true;
      playScene([["sint", `Boem. Jouw beurt, ${C.naam}. Als je durft.`, 3.5]]);
      $("#rapLars").hidden = false;
      $("#rapLars").scrollIntoView({ behavior: "smooth", block: "start" });
    };
    skipToLars = () => {
      cancelScene();
      $("#tossBtn").closest(".actions").hidden = true;
      $("#rapSint").hidden = true;
      if (rapPlaying) audio.onended = null;
      sintDone();
    };

    // Ronde 1: alleen de muziek. Sint en Lars draaien naar elkaar, armen over elkaar,
    // Sint zet zijn staf neer, ze deinen mee en Sint praat rustig mee (geen tekst/ballonnen).
    $("#playRap").onclick = () => {
      stopRap(); cancelScene();
      hideBubbles();
      fadeBg(0, 600);         // beat uit tijdens de rap van de Sint
      $("#playRap").textContent = "↻ Opnieuw vanaf het begin";
      audio.src = C.rapAudio;
      audio.currentTime = 0;
      audio.play().then(() => {
        rapPlaying = true;
        $("#rapNow").hidden = false;
        g("rap_start", C.rapBpm || 91.34);
        audio.onended = sintDone;
      }).catch(() => {
        $("#rapNow").hidden = false;
        $("#rapNow").textContent = "De muziek kon niet starten. Tik nog een keer op de knop.";
      });
    };

    // Lars rapt live; zijn mond beweegt tot hij op Klaar drukt
    $("#larsStart").onclick = () => {
      stopRap(); cancelScene();
      $("#larsStart").hidden = true; $("#larsKlaar").hidden = false;
      const keep = () => lars("", 4, 4);   // mond beweegt, geen tekstballon
      keep(); larsTalk = setInterval(keep, 3800);
      g("rap_move", "lars|1");             // door de knieen, armen opzij, op de maat
      prisjTimer = setTimeout(() => g("prisjadka", "lars"), 10000);   // na 10 s een kozakkendans: 4 trappen
    };
    $("#larsKlaar").onclick = () => {
      clearInterval(larsTalk); larsTalk = null;
      clearTimeout(prisjTimer); prisjTimer = null;
      g("rap_move", "lars|0");
      lars("Mic drop.", 2.0);
      setTimeout(() => complete(2), 1500);
    };
  }
  // tekstballon: regel afbreken op ~16 tekens
  function wrap(t, w = 16) {
    const out = []; let line = "";
    for (const word of t.split(" ")) {
      if ((line + " " + word).trim().length > w && line) { out.push(line); line = word; }
      else line = (line + " " + word).trim();
    }
    if (line) out.push(line);
    return out.join("\n");
  }

  // ---------------- Level 3: jargon ----------------
  function jargon() {
    openPanel(`<p class="step">Opdracht 3</p><h3>Piet snapt het niet</h3>
      <p>Piet snapt helemaal niks van Technische Bedrijfskunde. Leg hem deze termen uit, ${C.naam}.
      (De familie speelt Piet.) Snapt Piet het? Vink hem af.</p>
      <div class="terms">${C.jargon.map((j, n) => `<label class="term"><input type="checkbox" data-n="${n}"><span><b>${j.term}</b><small>${j.tip}</small></span></label>`).join("")}</div>
      <div class="actions"><button class="btn btn-gold" id="pietSnapt" disabled>Piet snapt het! 🎓</button>
      <button class="btn btn-small" id="spiek">💡 Spiekbriefje voor Piet</button></div>`);
    // de uitleg staat verborgen; alleen Piet (de familie) mag spieken
    $("#spiek").onclick = () => {
      const open = $(".terms").classList.toggle("show-tips");
      $("#spiek").textContent = open ? "🙈 Spiekbriefje weg" : "💡 Spiekbriefje voor Piet";
    };
    const boxes = [...document.querySelectorAll(".term input")];
    const reacties = ["Piet: 'Ahhh... nee.'", "Piet: 'Dus... pepernoten?'", "Piet: 'Ik snap het! ...denk ik.'"];
    boxes.forEach((b) => b.addEventListener("change", () => {
      if (b.checked) { cancelScene(); sint(wrap(reacties[b.dataset.n % reacties.length]), 3); }
      $("#pietSnapt").disabled = !boxes.every((x) => x.checked);
    }));
    $("#pietSnapt").onclick = () => complete(3);
  }

  // ---------------- Level 4: briefje ----------------
  function briefje() {
    openPanel(`<p class="step">Opdracht 4</p><h3>Het briefje</h3>
      <p>Ergens in huis ligt een briefje met een geheime code.</p>
      <p><i>${C.briefjeHint}</i></p>
      <div class="code-row"><input id="code" autocomplete="off" placeholder="CODE"><button class="btn btn-red" id="checkCode">Check</button></div>
      <div class="feedback" id="fb"></div>`);
    const check = () => {
      const v = $("#code").value.trim().toUpperCase();
      if (v === C.briefjeCode.toUpperCase()) { ping(); g("sint_nod"); complete(4); }
      else {
        $("#fb").className = "feedback bad"; $("#fb").textContent = "Dat is hem niet. Zoek verder!";
        cancelScene(); punish(() => g("sint_say", "level4_fail"));
      }
    };
    $("#checkCode").onclick = check;
    $("#code").addEventListener("keydown", (e) => e.key === "Enter" && check());
  }

  // ---------------- Winst ----------------
  let unwrapTimer = null;
  function win() {
    hideBubbles();
    clearTimeout(unwrapTimer); $("#unwrapMsg").hidden = true;
    document.body.classList.add("winning");   // spel als vak naast de eindtekst: Lars doet de wiggle
    g("win_dance", "1");
    g("win");
    $("#win").hidden = false;
    confetti();
  }
  function confetti() {
    const cv = $("#confetti"), ctx = cv.getContext("2d");
    const resize = () => { cv.width = innerWidth; cv.height = innerHeight; };
    resize(); addEventListener("resize", resize);
    const cols = ["#f2b632", "#b3151b", "#fff6e3", "#ffe08a", "#7d0d12"];
    const bits = Array.from({ length: 160 }, () => ({
      x: Math.random() * cv.width, y: -Math.random() * cv.height, r: 4 + Math.random() * 6,
      vy: 1.5 + Math.random() * 3, vx: -1 + Math.random() * 2, a: Math.random() * 6, c: cols[Math.floor(Math.random() * cols.length)],
    }));
    const tick = () => {
      if ($("#win").hidden) return;
      ctx.clearRect(0, 0, cv.width, cv.height);
      for (const b of bits) {
        b.y += b.vy; b.x += b.vx; b.a += 0.05;
        if (b.y > cv.height + 10) { b.y = -10; b.x = Math.random() * cv.width; }
        ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.a); ctx.fillStyle = b.c;
        ctx.fillRect(-b.r / 2, -b.r / 4, b.r, b.r / 2); ctx.restore();
      }
      requestAnimationFrame(tick);
    };
    tick();
  }

  // ---------------- geluidseffecten (Godot vraagt erom via postMessage) ----------------
  const SFX = { tik: new Audio("audio/tik.wav"), scheet: new Audio("audio/scheet.mp3?k=40"), ping: new Audio("audio/ping.wav"),
                victory: new Audio("audio/victory.mp3") };
  // rad-tikjes: kleine pool zodat snelle tikjes elkaar niet afkappen
  const RAD = Array.from({ length: 4 }, () => { const a = new Audio("audio/rad.wav"); a.preload = "auto"; return a; });
  let radI = 0;
  // effecten ook in het geheugen (Web Audio): starten meteen, zonder de vertraging van <audio>
  const SFX_BUF = {};
  const SFX_FILES = { tik: "tik.wav", scheet: "scheet.mp3", ping: "ping.wav", victory: "victory.mp3", rad: "rad.wav" };
  if (actx) for (const [n, f] of Object.entries(SFX_FILES))
    fetch("audio/" + f + "?k=40").then((r) => r.arrayBuffer())
      .then((b) => new Promise((res, rej) => actx.decodeAudioData(b, res, rej))).then((buf) => (SFX_BUF[n] = buf)).catch(() => {});
  function playSfx(name) {
    if (actx && SFX_BUF[name] && actx.state === "running") {
      const src = actx.createBufferSource(); src.buffer = SFX_BUF[name]; src.connect(actx.destination); src.start(); return;
    }
    const a = name === "rad" ? RAD[radI++ % RAD.length] : SFX[name];
    if (!a) return;
    try { a.currentTime = 0; a.play().catch(() => {}); } catch {}
  }
  const radTick = () => playSfx("rad");
  const ping = () => playSfx("ping");
  Object.values(SFX).forEach((a) => (a.preload = "auto"));
  function unlockSfx() {   // telefoons: geluid moet eerst één keer binnen een klik gestart zijn
    for (const a of Object.values(SFX)) {
      a.muted = true;
      a.play().then(() => { a.pause(); a.currentTime = 0; a.muted = false; }).catch(() => { a.muted = false; });
    }
  }
  addEventListener("message", (e) => {
    const m = e.data;
    if (!m || m.type !== "sfx" || !SFX[m.name]) return;
    playSfx(m.name);
    if (m.name === "tik") setTimeout(() => lars("AU!", 1.6), 250);   // bij de scheet: geen tekst, alleen het geluid
  });

  // ---------------- tekstballonnen (Godot stuurt via postMessage) ----------------
  const bubbleTimers = {};
  addEventListener("message", (e) => {
    const m = e.data;
    if (!m || m.type !== "speech") return;
    const el = m.who === "lars" ? $("#bubbleLars") : $("#bubbleSint");
    if (!String(m.text).trim()) { el.hidden = true; return; }
    const vdur = speakVoice(m.who === "lars" ? "lars" : "sint", m.text);
    if (vdur) m.dur = Math.max(+m.dur || 0, vdur + 0.3);
    // eindpagina: als Lars zijn laatste zin heeft gezegd, komt de eindtekst groot in beeld
    if (m.who === "lars" && document.body.classList.contains("winning") && C.eindTekst) {
      clearTimeout(unwrapTimer);
      unwrapTimer = setTimeout(() => {
        if (!document.body.classList.contains("winning")) return;
        const u = $("#unwrapMsg"); u.textContent = "🎁 " + C.eindTekst; u.hidden = false;
      }, ((vdur || +m.dur || 3) + 0.4) * 1000);
    }
    const show = () => {
      el.textContent = String(m.text).replace(/\s*\n\s*/g, " ");
      el.hidden = false;
      placeBubble(el, m.who === "lars" ? "lars" : "sint", m.hx);
      el.classList.remove("pop"); void el.offsetWidth; el.classList.add("pop");
      clearTimeout(bubbleTimers[m.who]);
      bubbleTimers[m.who] = setTimeout(() => (el.hidden = true), Math.max(1.5, +m.dur || 3) * 1000 + 600);
    };
    clearTimeout(bubbleTimers[m.who]);
    if (vdur && lastLag > 0.01) bubbleTimers[m.who] = setTimeout(show, lastLag * 1000); else show();
  });

  // Ballon horizontaal bij het hoofd van de spreker; het puntje wijst naar het hoofd.
  // Sint: ballon links van zijn hoofd, Lars: rechts ervan (zo overlappen ze elkaar niet).
  function placeBubble(el, who, hx) {
    const stage = $("#stage").getBoundingClientRect();
    // Lange tekst: ballon breder maken (tot over beide poppetjes heen) i.p.v. hoger,
    // zodat hij boven de hoofden blijft en niet over het hoofd van de Sint valt.
    el.style.right = "auto"; el.style.left = "0px"; el.style.maxWidth = "";
    if (stage.width) {
      const lh = parseFloat(getComputedStyle(el).lineHeight) || 24;
      const maxH = Math.min(lh * 2 + 30, stage.height * 0.25);
      for (let pct = 38; el.offsetHeight > maxH && pct < 96; pct += 8) el.style.maxWidth = Math.min(96, pct + 8) + "%";
    }
    if (typeof hx !== "number" || !stage.width) { el.style.left = el.style.right = ""; return; }
    const w = el.offsetWidth, pad = 8, anchor = hx * stage.width;
    let left = who === "lars" ? anchor - 34 : anchor - w + 34;
    left = Math.max(pad, Math.min(stage.width - w - pad, left));
    el.style.left = left + "px";
    const tail = Math.max(14, Math.min(w - 26, anchor - left - 12));
    el.style.setProperty("--tail", tail + "px");
  }

  function hideBubbles() { $("#bubbleSint").hidden = true; $("#bubbleLars").hidden = true; }

  // ---------------- start ----------------
  document.querySelectorAll(".naam").forEach((n) => (n.textContent = C.naam));
  $("#startBtn").onclick = () => {
    unlockSfx();
    try { if (actx && actx.state !== "running") actx.resume(); } catch {}

    $("#intro").hidden = true;
    $("#app").hidden = false;
    startGame();
    renderBoard();
    if (done.length === 5) win();
  };
  $("#panelClose").onclick = closePanel;
  // Herhaal: het level waar je in zit opnieuw (dialoog + opdracht). Zit je niet in een level,
  // dan het volgende level; alleen helemaal aan het begin de openingsdialoog.
  $("#replayBtn").onclick = () => {
    if (currentLevel) return openLevel(currentLevel);
    const next = LEVELS.find((l) => !isDone(l.id));
    if (done.length === 0 && $("#panel").hidden) return playScene(C.intro);
    if (next) openLevel(next.id);
  };
  // Skip (testmodus): rap van de Sint overslaan, anders de huidige opdracht meteen halen
  if (TEST) {
    $("#skipBtn").hidden = false;
    $("#skipBtn").onclick = () => {
      // in de rap battle: meteen naar de beurt van Lars (loting en rap van de Sint overslaan)
      if (currentLevel === 2 && skipToLars && $("#rapLars") && $("#rapLars").hidden) return skipToLars();
      cancelScene(); hideBubbles();
      if (currentLevel) complete(currentLevel);
    };
  }
  $("#winClose").onclick = () => {
    $("#win").hidden = true;
    clearTimeout(unwrapTimer); $("#unwrapMsg").hidden = true;
    document.body.classList.remove("winning");
    g("win_dance", "0");
  };
  $("#resetBtn").onclick = () => {
    if (confirm("Alle voortgang wissen en opnieuw beginnen?")) { done = []; save(); closePanel(); renderBoard(); }
  };
})();
