import { useUI } from "../stores/ui";

export const UI_LANGS = { en: "English", hi: "हिन्दी", es: "Español" } as const;
export type Lang = keyof typeof UI_LANGS;

/** English text is the key, so anything not translated yet still reads properly. Legal and safety pages are English only. */
const dict: Record<Exclude<Lang, "en">, Record<string, string>> = {
  hi: {
    "Home": "होम", "How it works": "यह कैसे काम करता है", "Community guidelines": "समुदाय के नियम", "Safety": "सुरक्षा", "About us": "हमारे बारे में", "Sign in": "साइन इन", "Create account": "खाता बनाएँ", "Menu": "मेन्यू", "Profile": "प्रोफ़ाइल", "Friends": "दोस्त",
    "The world is one Hello away.": "दुनिया बस एक नमस्ते दूर है।",
    "Meet strangers, discover cultures, share stories and create meaningful connections, one conversation at a time.": "अजनबियों से मिलें, नई संस्कृतियाँ जानें, कहानियाँ बाँटें और सच्चे रिश्ते बनाएँ, एक बार में एक बातचीत।",
    "Start video chat": "वीडियो चैट शुरू करें", "Voice chat": "वॉइस चैट", "Text chat": "टेक्स्ट चैट", "Video chat": "वीडियो चैट", "Private room": "निजी रूम", "No account needed. For adults aged 18 and over.": "खाते की ज़रूरत नहीं। केवल 18 वर्ष और उससे अधिक उम्र के लिए।",
    "Start": "शुरू करें", "Stop": "रोकें", "Next": "अगला", "Cancel": "रद्द करें", "Report": "रिपोर्ट करें", "Block": "ब्लॉक करें", "Write a message": "संदेश लिखें", "Send": "भेजें",
    "Looking for someone to talk to": "बात करने के लिए किसी को ढूँढ रहे हैं", "Connecting": "जुड़ रहे हैं", "Connected": "जुड़ गए", "Your interests": "आपकी रुचियाँ", "Your language": "आपकी भाषा", "Your country": "आपका देश", "They speak": "वे बोलते हों", "They're from": "वे यहाँ से हों", "Any language": "कोई भी भाषा", "Anywhere": "कहीं से भी",
    "Mute": "म्यूट करें", "Unmute": "अनम्यूट करें", "Turn camera off": "कैमरा बंद करें", "Turn camera on": "कैमरा चालू करें", "Find someone new": "किसी नए को ढूँढें",
  },
  es: {
    "Home": "Inicio", "How it works": "Cómo funciona", "Community guidelines": "Normas de la comunidad", "Safety": "Seguridad", "About us": "Quiénes somos", "Sign in": "Entrar", "Create account": "Crear cuenta", "Menu": "Menú", "Profile": "Perfil", "Friends": "Amigos",
    "The world is one Hello away.": "El mundo está a un Hola de distancia.",
    "Meet strangers, discover cultures, share stories and create meaningful connections, one conversation at a time.": "Conoce a desconocidos, descubre culturas, comparte historias y crea conexiones de verdad, una conversación a la vez.",
    "Start video chat": "Empezar videochat", "Voice chat": "Chat de voz", "Text chat": "Chat de texto", "Video chat": "Videochat", "Private room": "Sala privada", "No account needed. For adults aged 18 and over.": "Sin cuenta. Solo para mayores de 18 años.",
    "Start": "Empezar", "Stop": "Parar", "Next": "Siguiente", "Cancel": "Cancelar", "Report": "Denunciar", "Block": "Bloquear", "Write a message": "Escribe un mensaje", "Send": "Enviar",
    "Looking for someone to talk to": "Buscando a alguien con quien hablar", "Connecting": "Conectando", "Connected": "Conectado", "Your interests": "Tus intereses", "Your language": "Tu idioma", "Your country": "Tu país", "They speak": "Que hable", "They're from": "Que sea de", "Any language": "Cualquier idioma", "Anywhere": "Cualquier lugar",
    "Mute": "Silenciar", "Unmute": "Activar micrófono", "Turn camera off": "Apagar cámara", "Turn camera on": "Encender cámara", "Find someone new": "Buscar a otra persona",
  },
};
export function useT() {
  const lang = useUI((s) => s.lang);
  return (text: string) => (lang === "en" ? text : (dict[lang][text] ?? text));
}
const names = new Intl.DisplayNames(["en"], { type: "region" });
export const countryName = (code: string) => names.of(code) ?? code;
export const clock = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), pad = (n: number) => String(n).padStart(2, "0"); return `${h ? `${h}:` : ""}${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; };
