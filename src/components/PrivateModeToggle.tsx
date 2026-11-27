import React, { useEffect, useRef, useState } from "react";
import { Cloud, Lock, Settings2, RefreshCw } from "lucide-react";
import { useLang } from "../i18n/lang";
import {
  checkOllama,
  getProvider,
  LOCAL_DEFAULTS,
  localModel,
  OllamaCheck,
  ollamaUrl,
  onProviderChange,
  Provider,
  setLocalModel,
  setOllamaUrl,
  setProvider,
} from "../services/localLLM";

/**
 * Header switch: Cloud (Gemini) or Private (local Ollama models; the contract stays on this
 * machine). Switching to Private first checks that Ollama answers; otherwise it stays on Cloud.
 */
export function PrivateModeToggle() {
  const { L } = useLang();
  const [provider, setP] = useState<Provider>(getProvider);
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState(ollamaUrl);
  const [model, setModel] = useState(localModel);
  const [check, setCheck] = useState<OllamaCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => onProviderChange(setP), []);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const runCheck = async () => {
    setBusy(true);
    setOllamaUrl(url);
    const r = await checkOllama(url);
    setCheck(r);
    setBusy(false);
    return r;
  };

  const goPrivate = async () => {
    const r = await runCheck();
    if (r.ok) {
      // Use an installed model when the default one isn't pulled.
      if (!r.models.some((m) => m === model || m === `${model}:latest`)) {
        const chat = r.models.find((m) => !/embed/i.test(m));
        if (chat) {
          setModel(chat);
          setLocalModel(chat);
        }
      }
      setProvider("ollama");
    } else {
      setOpen(true);
    }
  };

  const chatModels = check?.ok ? check.models.filter((m) => !/embed/i.test(m)) : [];
  const embedMissing = check?.ok && check.missing.includes(LOCAL_DEFAULTS.embed);

  return (
    <div className="privateMode" ref={box}>
      <div className="pillToggle" role="group" aria-label={L("AI provider", "এআই প্রদানকারী")}>
        <button className={provider === "gemini" ? "on" : ""} onClick={() => setProvider("gemini")} title={L("Gemini in the cloud", "ক্লাউডে Gemini")}>
          <Cloud size={13} /> <span className="lbl">{L("Cloud", "ক্লাউড")}</span>
        </button>
        <button
          className={provider === "ollama" ? "on private" : ""}
          onClick={goPrivate}
          disabled={busy}
          title={L(`Local models via Ollama (${localModel()}); the contract stays on this machine`, `Ollama-র লোকাল মডেল (${localModel()}); চুক্তি এই কম্পিউটারেই থাকে`)}
        >
          <Lock size={13} /> <span className="lbl">{L("Private", "প্রাইভেট")}</span>
        </button>
      </div>
      <button className="iconBtn" onClick={() => { setOpen((o) => !o); if (!check) runCheck(); }} aria-label={L("Private mode settings", "প্রাইভেট মোডের সেটিংস")} title={L("Private mode settings", "প্রাইভেট মোডের সেটিংস")}>
        <Settings2 size={16} />
      </button>

      {open && (
        <div className="privatePanel" role="dialog" aria-label={L("Private mode settings", "প্রাইভেট মোডের সেটিংস")}>
          <b>{L("Private mode (Ollama)", "প্রাইভেট মোড (Ollama)")}</b>
          <p>{L("Every AI call goes to the local models below instead of Gemini. Saved cloud demo runs and Library semantic ranking are off in this mode.", "সব এআই কাজ Gemini-র বদলে নিচের লোকাল মডেলে যায়। এই মোডে সংরক্ষিত ক্লাউড ডেমো ও লাইব্রেরির অর্থভিত্তিক সাজানো বন্ধ থাকে।")}</p>

          <label>
            {L("Ollama URL", "Ollama URL")}
            <input value={url} onChange={(e) => setUrl(e.target.value)} onBlur={() => setOllamaUrl(url)} placeholder={LOCAL_DEFAULTS.url} spellCheck={false} />
          </label>

          <label>
            {L("Model", "মডেল")}
            {chatModels.length ? (
              <select value={model} onChange={(e) => { setModel(e.target.value); setLocalModel(e.target.value); }}>
                {!chatModels.includes(model) && <option value={model}>{model} ({L("not installed", "ইনস্টল নেই")})</option>}
                {chatModels.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            ) : (
              <input value={model} onChange={(e) => setModel(e.target.value)} onBlur={() => setLocalModel(model)} spellCheck={false} />
            )}
          </label>

          <div className="privateStatus" role="status">
            <button onClick={runCheck} disabled={busy}>
              <RefreshCw size={13} className={busy ? "spin" : ""} /> {L("Check", "যাচাই")}
            </button>
            {check && (check.ok ? (
              <span className="ok">{L(`Connected · ${check.models.length} model(s)`, `সংযুক্ত · ${check.models.length}টি মডেল`)}</span>
            ) : (
              <span className="bad">{L(`Start Ollama (${check.error})`, `Ollama চালু করুন (${check.error})`)}</span>
            ))}
          </div>
          {embedMissing && (
            <p className="warn">{L(`Retrieval needs the embedding model: ollama pull ${LOCAL_DEFAULTS.embed}. Without it, agents get the whole contract.`, `খোঁজের জন্য এমবেডিং মডেল দরকার: ollama pull ${LOCAL_DEFAULTS.embed}। না থাকলে এজেন্টরা পুরো চুক্তি পায়।`)}</p>
          )}
          {check && !check.ok && (
            <p className="hint">
              {L("Install Ollama, run ", "Ollama ইনস্টল করে চালান ")}<code>ollama pull {LOCAL_DEFAULTS.model}</code>{L(", and allow this site: ", ", এবং এই সাইটকে অনুমতি দিন: ")}
              <code>OLLAMA_ORIGINS={location.origin}</code>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
