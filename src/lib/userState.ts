import { supabase } from "./supabaseClient";

// 챗봇에서 사용할 현재 사용자 이메일 전역변수
// 초기값: null
export let currentUserEmail: string | null = null;

// 검색 결과 타입 정의
export interface SearchResult {
  product_id: string;
  name: string;
  description?: string;
  price: number;
  category?: string;
  image_url?: string;
  stock?: number;
}

// 마지막 검색 결과를 저장하는 전역변수
// 초기값: 빈 배열
export let lastSearchResults: SearchResult[] = [];

/**
 * 현재 사용자 이메일을 설정하는 함수
 * @param email - 설정할 이메일 주소 (null로 설정 가능)
 */
export const setCurrentUserEmail = (email: string | null): void => {
  currentUserEmail = email;
};

/**
 * 현재 사용자 이메일을 가져오는 함수
 * @returns 현재 사용자 이메일 또는 null
 */
export const getCurrentUserEmail = (): string | null => {
  return currentUserEmail;
};

/**
 * 마지막 검색 결과를 설정하는 함수
 * @param results - 검색 결과 배열
 */
export const setLastSearchResults = (results: SearchResult[]): void => {
  lastSearchResults = results;
  console.log(`마지막 검색 결과 업데이트: ${results.length}개 상품`);
};

/**
 * 마지막 검색 결과를 가져오는 함수
 * @returns 마지막 검색 결과 배열
 */
export const getLastSearchResults = (): SearchResult[] => {
  return lastSearchResults;
};

/**
 * 스토리지에서 사용자 정보를 파싱하여 이메일을 추출하는 헬퍼 함수
 * @param storageData - 스토리지에서 가져온 데이터 (문자열 또는 객체)
 * @returns 이메일 주소 또는 null
 */
const extractEmailFromStorage = (storageData: string | null): string | null => {
  if (!storageData) return null;

  try {
    // JSON 문자열인 경우 파싱
    const parsed = typeof storageData === "string" ? JSON.parse(storageData) : storageData;
    
    // user 객체에서 이메일 찾기
    if (parsed?.user?.email) {
      return parsed.user.email;
    }
    
    // userInfo 객체에서 이메일 찾기
    if (parsed?.userInfo?.email) {
      return parsed.userInfo.email;
    }
    
    // 직접 이메일 필드가 있는 경우
    if (parsed?.email) {
      return parsed.email;
    }
    
    // 객체가 아닌 경우 문자열로 이메일인지 확인
    if (typeof parsed === "string" && parsed.includes("@")) {
      return parsed;
    }
  } catch (error) {
    // JSON 파싱 실패 시 문자열로 처리
    if (typeof storageData === "string" && storageData.includes("@")) {
      return storageData;
    }
  }
  
  return null;
};

/**
 * 로그인 정보를 확인하는 함수
 * 확인 순서:
 * 1. localStorage에서 user 또는 userInfo 찾기
 * 2. sessionStorage에서 user 또는 userInfo 찾기
 * 3. Supabase Auth 세션에서 user.email 찾기
 * 
 * 이메일을 찾으면 currentUserEmail에 저장하고 콘솔에 출력
 * 못 찾으면 currentUserEmail을 null로 유지하고 콘솔에 출력
 */
export const checkLoginInfo = async (): Promise<void> => {
  let foundEmail: string | null = null;

  // 1. localStorage에서 user 또는 userInfo 찾기
  try {
    const localUser = localStorage.getItem("user");
    const localUserInfo = localStorage.getItem("userInfo");
    
    if (localUser) {
      foundEmail = extractEmailFromStorage(localUser);
    }
    
    if (!foundEmail && localUserInfo) {
      foundEmail = extractEmailFromStorage(localUserInfo);
    }
  } catch (error) {
    console.warn("localStorage 접근 오류:", error);
  }

  // 2. sessionStorage에서 user 또는 userInfo 찾기
  if (!foundEmail) {
    try {
      const sessionUser = sessionStorage.getItem("user");
      const sessionUserInfo = sessionStorage.getItem("userInfo");
      
      if (sessionUser) {
        foundEmail = extractEmailFromStorage(sessionUser);
      }
      
      if (!foundEmail && sessionUserInfo) {
        foundEmail = extractEmailFromStorage(sessionUserInfo);
      }
    } catch (error) {
      console.warn("sessionStorage 접근 오류:", error);
    }
  }

  // 3. Supabase Auth 세션에서 user.email 찾기
  if (!foundEmail) {
    try {
      const { data } = await supabase.auth.getUser();
      if (data?.user?.email) {
        foundEmail = data.user.email;
      }
    } catch (error) {
      console.warn("Supabase Auth 조회 오류:", error);
    }
  }

  // 결과 처리
  if (foundEmail) {
    setCurrentUserEmail(foundEmail);
    console.log(`로그인 이메일: ${foundEmail}`);
  } else {
    setCurrentUserEmail(null);
    console.log("로그인 정보 없음");
  }
};

