import { createClient } from "@supabase/supabase-js";

// Supabase 설정 (환경 변수에서 가져오기)
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || "https://vokdtihuzdbcgylftrar.supabase.co";
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || "";

if (!SUPABASE_ANON_KEY) {
  console.warn("VITE_SUPABASE_ANON_KEY가 설정되지 않았습니다. .env 파일을 확인해주세요.");
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
export default supabase;


