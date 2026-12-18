import clinica from "../../config/clinica.json";
import systemBase from "../../prompts/system.md";
import router from "../../prompts/router.md";

/** Prompt fijo del agente: guion + datos del consultorio. Sin fechas, para que la caché funcione. */
export const SYSTEM_PROMPT = `${systemBase}\nInformación del consultorio (JSON):\n${JSON.stringify(clinica, null, 2)}`;
export const ROUTER_PROMPT = router;
