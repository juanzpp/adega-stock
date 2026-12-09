"use client";

import { useEffect, useRef, useState } from "react";
import { BrowserMultiFormatReader, IScannerControls } from "@zxing/browser";
import { Camera, PackagePlus, PackageMinus, ScanLine, X, CircleAlert, CheckCircle2, LogIn, LogOut } from "lucide-react";
import { supabase } from "@/lib/supabase";

type Product = {
  id: string; name: string; brand: string | null; volume: string | null;
  stock: number; barcode: string;
};
type Mode = "entry" | "exit";

export default function Home() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const [mode, setMode] = useState<Mode>("entry");
  const [scanning, setScanning] = useState(false);
  const [barcode, setBarcode] = useState("");
  const [product, setProduct] = useState<Product | null>(null);
  const [packageCount, setPackageCount] = useState("0");
  const [looseCount, setLooseCount] = useState("0");
  const [unitsPerPackage, setUnitsPerPackage] = useState("1");
  const [costPerPackage, setCostPerPackage] = useState("");
  const [reason, setReason] = useState("retirada_manual");
  const [message, setMessage] = useState("Pronto para iniciar uma movimentação.");
  const [busy, setBusy] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    if (!supabase) { setAuthReady(true); return; }
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setIsAdmin(data.session?.user.app_metadata?.role === "admin");
      setAuthReady(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setIsAdmin(session?.user.app_metadata?.role === "admin");
      setAuthReady(true);
    });
    return () => { mounted = false; listener.subscription.unsubscribe(); };
  }, []);

  async function signIn() {
    if (!supabase) return;
    setAuthBusy(true); setAuthMessage("");
    const { error } = await supabase.auth.signInWithPassword({ email: authEmail.trim(), password: authPassword });
    if (error) setAuthMessage(error.message);
    else setAuthMessage("Acesso autorizado.");
    setAuthBusy(false);
  }

  async function signOut() {
    await supabase?.auth.signOut();
    setIsAdmin(false);
  }

  async function stopScanner() {
    controlsRef.current?.stop();
    controlsRef.current = null;
    setScanning(false);
  }

  async function startScanner() {
    if (!videoRef.current) return;
    if (!window.isSecureContext) {
      setMessage("A câmera exige HTTPS ou localhost.");
      return;
    }
    try {
      const reader = new BrowserMultiFormatReader();
      setScanning(true);
      setMessage("Aponte a câmera para o código de barras.");
      controlsRef.current = await reader.decodeFromVideoDevice(
        undefined, videoRef.current,
        async (result) => {
          if (!result) return;
          const code = result.getText();
          await stopScanner();
          setBarcode(code);
          await lookupBarcode(code);
        }
      );
    } catch {
      setScanning(false);
      setMessage("Não foi possível acessar a câmera. Verifique a permissão do navegador.");
    }
  }

  async function lookupBarcode(code: string) {
    if (!code.trim()) return;
    setBusy(true);
    setProduct(null);
    setMessage("Procurando produto...");
    try {
      if (!supabase) {
        setMessage("Conecte o Supabase usando o arquivo .env.local para pesquisar produtos.");
        return;
      }
      const { data, error } = await supabase.rpc("lookup_product_by_barcode", { p_barcode: code });
      if (error) throw error;
      if (data?.length) {
        const row = data[0];
        setProduct({
          id: row.product_id, name: row.name, brand: row.brand, volume: row.volume,
          stock: Number(row.physical_quantity ?? 0), barcode: code
        });
        setMessage("Produto identificado. Informe a quantidade.");
      } else {
        setMessage("Produto não encontrado. A próxima etapa habilitará consulta externa e cadastro manual.");
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Falha ao consultar o produto.");
    } finally {
      setBusy(false);
    }
  }

  async function saveMovement() {
    if (!supabase || !product) return;
    const packages = Math.max(0, Number(packageCount) || 0);
    const loose = Math.max(0, Number(looseCount) || 0);
    const factor = Math.max(1, Number(unitsPerPackage) || 1);
    const totalUnits = packages * factor + loose;
    if (!Number.isInteger(totalUnits) || totalUnits <= 0) {
      setMessage("Informe uma quantidade válida em caixas ou unidades.");
      return;
    }
    if (mode === "entry" && (!costPerPackage || Number(costPerPackage) < 0)) {
      setMessage("Informe o custo de compra por caixa/embalagem.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.rpc("record_stock_movement", {
        p_movement_type: mode,
        p_reason: mode === "entry" ? "compra" : reason,
        p_items: [{
          product_id: product.id,
          package_quantity: packages,
          loose_quantity: loose,
          units_per_package: factor,
          unit_cost_per_package_cents: mode === "entry" ? Math.round(Number(costPerPackage) * 100) : null
        }]
      });
      if (error) throw error;
      setMessage(`Movimentação registrada: ${totalUnits} unidade(s).`);
      setProduct(null); setBarcode(""); setPackageCount("0"); setLooseCount("0"); setCostPerPackage("");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Não foi possível registrar a movimentação.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => () => { controlsRef.current?.stop(); }, []);

  if (!authReady) return <main className="shell"><div className="auth-card"><span className="eyebrow">ADEGA STOCK</span><h1>Carregando acesso...</h1></div></main>;
  if (!supabase) return <main className="shell"><div className="auth-card"><span className="eyebrow">CONFIGURAÇÃO NECESSÁRIA</span><h1>Conexão pendente</h1><p>O aplicativo ainda não recebeu as variáveis públicas do Supabase.</p></div></main>;
  if (!isAdmin) return (
    <main className="shell auth-shell">
      <section className="auth-card">
        <span className="eyebrow">GESTÃO OPERACIONAL</span><h1>Adega<span>.</span></h1>
        <h2>Acesso administrativo</h2><p>Entre com seu e-mail e senha cadastrados para o Adega Stock.</p>
        <label htmlFor="auth-email">E-mail</label><input id="auth-email" type="email" autoComplete="username" value={authEmail} onChange={e=>setAuthEmail(e.target.value)} placeholder="seu@email.com"/>
        <label htmlFor="auth-password">Senha</label><input id="auth-password" type="password" autoComplete="current-password" value={authPassword} onChange={e=>setAuthPassword(e.target.value)} placeholder="Sua senha"/>
        <button className="primary-button" disabled={authBusy || !authEmail || !authPassword} onClick={signIn}><LogIn size={18}/>{authBusy ? "Entrando..." : "Entrar"}</button>
        {authMessage && <p className="auth-message">{authMessage}</p>}
      </section>
    </main>
  );

  return (
    <main className="shell">
      <header className="topbar">
        <div><span className="eyebrow">GESTÃO OPERACIONAL</span><h1>Adega<span>.</span></h1></div>
        <button className="admin-pill" onClick={signOut}><LogOut size={14}/> SAIR</button>
      </header>

      <section className="intro">
        <span className="eyebrow">ESTOQUE CENTRAL</span>
        <h2>Movimentar bebidas</h2>
        <p>Escaneie o produto, informe caixas e unidades e registre a movimentação.</p>
      </section>

      <div className="mode-switch">
        <button className={mode === "entry" ? "mode active entry" : "mode"} onClick={() => {setMode("entry"); setProduct(null);}}>
          <PackagePlus size={19}/> Entrada
        </button>
        <button className={mode === "exit" ? "mode active exit" : "mode"} onClick={() => {setMode("exit"); setProduct(null);}}>
          <PackageMinus size={19}/> Saída
        </button>
      </div>

      <section className="scanner-card">
        <div className="section-heading"><div><span className="eyebrow">LEITOR POR CÂMERA</span><h3>Identificar produto</h3></div><ScanLine size={23}/></div>
        <div className="camera-frame">
          <video ref={videoRef} muted playsInline className={scanning ? "video visible" : "video"} />
          {!scanning && <div className="camera-placeholder"><Camera size={35}/><strong>Câmera desligada</strong><span>Toque para iniciar a leitura</span></div>}
          {scanning && <div className="scan-guide"><span/></div>}
        </div>
        <button className="primary-button" onClick={scanning ? stopScanner : startScanner}>
          {scanning ? <><X size={18}/> Parar câmera</> : <><Camera size={18}/> Abrir leitor</>}
        </button>
        <div className="manual-code">
          <label htmlFor="barcode">Ou digite o código de barras</label>
          <div className="input-row">
            <input id="barcode" value={barcode} onChange={e=>setBarcode(e.target.value)} placeholder="Ex.: 789..." inputMode="numeric"/>
            <button onClick={()=>lookupBarcode(barcode)} disabled={!barcode || busy}>Buscar</button>
          </div>
        </div>
      </section>

      {product && <section className="product-card">
        <span className="success-tag"><CheckCircle2 size={14}/> PRODUTO IDENTIFICADO</span>
        <h3>{product.name}</h3>
        <p>{[product.brand, product.volume].filter(Boolean).join(" • ")}</p>
        <div className="stock-line"><span>Estoque físico atual</span><strong>{product.stock} un.</strong></div>
        <div className="two-fields">
          <div><label>Caixas / fardos</label><input value={packageCount} onChange={e=>setPackageCount(e.target.value)} type="number" min="0" inputMode="numeric"/></div>
          <div><label>Unidades avulsas</label><input value={looseCount} onChange={e=>setLooseCount(e.target.value)} type="number" min="0" inputMode="numeric"/></div>
        </div>
        <div className="field"><label>Unidades por caixa/fardo</label><input value={unitsPerPackage} onChange={e=>setUnitsPerPackage(e.target.value)} type="number" min="1" inputMode="numeric"/></div>
        {mode === "entry" ? <div className="field"><label>Custo de compra por caixa (R$)</label><input value={costPerPackage} onChange={e=>setCostPerPackage(e.target.value)} type="number" min="0" step="0.01" placeholder="Ex.: 48,00" inputMode="decimal"/></div> :
          <div className="field"><label>Motivo da saída</label><select value={reason} onChange={e=>setReason(e.target.value)}><option value="retirada_manual">Retirada manual</option><option value="perda_avaria">Perda ou avaria</option><option value="consumo_interno">Consumo interno</option><option value="ajuste">Ajuste autorizado</option></select></div>}
        <button className="primary-button" disabled={busy} onClick={saveMovement}>{busy ? "Registrando..." : "Confirmar movimentação"}</button>
      </section>}

      <div className="status"><CircleAlert size={17}/><span>{message}</span></div>
      <footer>Controle de estoque • Uma adega, um estoque</footer>
    </main>
  );
}