import { useEffect, useState } from "react";

const CONSULTA = "(min-width: 1180px)";
const agora = () => typeof window !== "undefined" && !!window.matchMedia?.(CONSULTA).matches;

/** Cabe a lista e o boleto lado a lado? Abaixo disto o boleto abre em gaveta. */
export function useTelaLarga() {
  const [larga, setLarga] = useState(agora);
  useEffect(() => {
    const mql = window.matchMedia(CONSULTA);
    const mudou = () => setLarga(mql.matches);
    mudou();
    mql.addEventListener("change", mudou);
    return () => mql.removeEventListener("change", mudou);
  }, []);
  return larga;
}
