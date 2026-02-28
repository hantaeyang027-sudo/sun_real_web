import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { MessageCircle, X, Send, Loader2, ShoppingCart } from "lucide-react";
import { cn } from "@/lib/utils";
import { products, type Product } from "@/data/products";
import { useCart } from "@/context/CartContext";
import { supabase } from "@/lib/supabaseClient";
import { useToast } from "@/hooks/use-toast";
import { checkLoginInfo, setCurrentUserEmail, setLastSearchResults, getCurrentUserEmail, getLastSearchResults, type SearchResult as GlobalSearchResult } from "@/lib/userState";
import { requestSimplePayment, generateOrderId } from "@/lib/tossPayments";
import { saveOrderSession } from "@/lib/orderStorage";

interface SearchResult {
  product_id: string;
  name: string;
  description?: string;
  price: number;
  category?: string;
  image_url?: string;
  stock?: number; // 재고 수량
}

interface Message {
  id: string;
  text: string;
  sender: "user" | "bot";
  timestamp: Date;
  searchResults?: SearchResult[];
}

const ChatWidget = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "1",
      text: "안녕하세요! 도윤이의 피자가게입니다. 무엇을 도와드릴까요?",
      sender: "bot",
      timestamp: new Date(),
    },
  ]);
  const [inputValue, setInputValue] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const { addItem, items, totalItems, totalPrice } = useCart();
  const { toast } = useToast();

  // OpenAI API Key (환경 변수에서 가져오기)
  const OPENAI_API_KEY = import.meta.env.VITE_OPENAI_API_KEY || "";

  // 챗봇 시작 시 로그인 정보 확인
  useEffect(() => {
    void checkLoginInfo();

    // 인증 상태 변경 감지 (추가로 업데이트)
    const { data: sub } = supabase.auth.onAuthStateChange(async (_event, session) => {
      const userEmail = session?.user?.email || null;
      if (userEmail) {
        setCurrentUserEmail(userEmail);
        console.log(`로그인 이메일: ${userEmail}`);
      } else {
        // 로그아웃 시 다시 확인
        void checkLoginInfo();
      }
    });

    return () => {
      sub.subscription?.unsubscribe?.();
    };
  }, []);

  // Function Calling을 위한 함수 정의들
  const availableFunctions = {
    get_product_info: (args: { product_name?: string; product_id?: string }) => {
      let product: Product | undefined;
      if (args.product_id) {
        product = products.find((p) => p.id === args.product_id);
      } else if (args.product_name) {
        product = products.find(
          (p) => p.name.includes(args.product_name) || args.product_name?.includes(p.name)
        );
      }
      
      if (!product) {
        return JSON.stringify({ error: "상품을 찾을 수 없습니다." });
      }
      
      return JSON.stringify({
        id: product.id,
        name: product.name,
        description: product.description,
        price: product.price,
        category: product.category,
        ingredients: product.ingredients,
        concept: product.concept,
      });
    },

    search_products: async (args: { product_name: string }) => {
      try {
        console.log("상품 검색 시작:", args.product_name);
        
        // Supabase에서 상품 이름으로 검색 (대소문자 구분 없이)
        const { data, error } = await supabase
          .from("products")
          .select("product_id, name, description, price, category, ingredients, concept, marketing_point, image_url_main, stock")
          .ilike("name", `%${args.product_name}%`)
          .order("name", { ascending: true });

        if (error) {
          console.error("Supabase 검색 오류 상세:", {
            message: error.message,
            details: error.details,
            hint: error.hint,
            code: error.code,
          });
          
          // Supabase 오류 시 로컬 데이터로 fallback
          console.log("로컬 데이터로 fallback 검색 시도");
          const keyword = args.product_name.toLowerCase();
          const matched = products.filter(
            (p) =>
              p.name.toLowerCase().includes(keyword) ||
              p.description.toLowerCase().includes(keyword) ||
              p.ingredients.toLowerCase().includes(keyword) ||
              p.category.toLowerCase().includes(keyword)
          );
          
          if (matched.length === 0) {
            // 검색 결과가 없을 때도 빈 배열로 저장
            setLastSearchResults([]);
            return JSON.stringify({ 
              message: `"${args.product_name}"에 해당하는 상품을 찾을 수 없습니다.`,
              results: [],
              note: "데이터베이스 연결에 문제가 있어 로컬 데이터에서 검색했습니다."
            });
          }
          
          const results = matched.map((p) => ({
            product_id: p.id,
            name: p.name,
            description: p.description,
            price: p.price,
            category: p.category,
            ingredients: p.ingredients,
            concept: p.concept,
            image_url: p.image_url_main,
            stock: null, // 로컬 데이터에는 재고 정보가 없음
          }));
          
          // 검색 결과를 전역 변수에 저장
          setLastSearchResults(results);
          
          return JSON.stringify({
            message: `${matched.length}개의 상품을 찾았습니다.`,
            results: results,
            note: "데이터베이스 연결에 문제가 있어 로컬 데이터에서 검색했습니다."
          });
        }

        if (!data || data.length === 0) {
          // Supabase에서 결과가 없을 때도 로컬 데이터로 fallback
          console.log("Supabase에서 결과 없음, 로컬 데이터로 fallback 검색 시도");
          const keyword = args.product_name.toLowerCase();
          const matched = products.filter(
            (p) =>
              p.name.toLowerCase().includes(keyword) ||
              p.description.toLowerCase().includes(keyword) ||
              p.ingredients.toLowerCase().includes(keyword) ||
              p.category.toLowerCase().includes(keyword)
          );
          
          if (matched.length === 0) {
            // 검색 결과가 없을 때도 빈 배열로 저장
            setLastSearchResults([]);
            return JSON.stringify({ 
              message: `"${args.product_name}"에 해당하는 상품을 찾을 수 없습니다.`,
              results: []
            });
          }
          
          const results = matched.map((p) => ({
            product_id: p.id,
            name: p.name,
            description: p.description,
            price: p.price,
            category: p.category,
            ingredients: p.ingredients,
            concept: p.concept,
            image_url: p.image_url_main,
            stock: null, // 로컬 데이터에는 재고 정보가 없음
          }));
          
          // 검색 결과를 전역 변수에 저장
          setLastSearchResults(results);
          
          return JSON.stringify({
            message: `${matched.length}개의 상품을 찾았습니다.`,
            results: results,
          });
        }

        console.log("Supabase 검색 성공:", data.length, "개 결과");
        const results = data.map((p) => ({
          product_id: p.product_id,
          name: p.name,
          description: p.description,
          price: Number(p.price),
          category: p.category,
          ingredients: p.ingredients,
          concept: p.concept,
          marketing_point: p.marketing_point,
          image_url: p.image_url_main,
          stock: p.stock !== undefined && p.stock !== null ? Number(p.stock) : null,
        }));
        
        // 검색 결과를 전역 변수에 저장
        setLastSearchResults(results);
        
        return JSON.stringify({
          message: `${data.length}개의 상품을 찾았습니다.`,
          results: results,
        });
      } catch (error) {
        console.error("상품 검색 예외 오류:", error);
        
        // 예외 발생 시에도 로컬 데이터로 fallback
        try {
          const keyword = args.product_name.toLowerCase();
          const matched = products.filter(
            (p) =>
              p.name.toLowerCase().includes(keyword) ||
              p.description.toLowerCase().includes(keyword) ||
              p.ingredients.toLowerCase().includes(keyword) ||
              p.category.toLowerCase().includes(keyword)
          );
          
          if (matched.length === 0) {
            // 검색 결과가 없을 때도 빈 배열로 저장
            setLastSearchResults([]);
            return JSON.stringify({ 
              error: `"${args.product_name}"에 해당하는 상품을 찾을 수 없습니다.`,
              results: []
            });
          }
          
          const results = matched.map((p) => ({
            product_id: p.id,
            name: p.name,
            description: p.description,
            price: p.price,
            category: p.category,
            ingredients: p.ingredients,
            concept: p.concept,
            image_url: p.image_url_main,
            stock: null, // 로컬 데이터에는 재고 정보가 없음
          }));
          
          // 검색 결과를 전역 변수에 저장
          setLastSearchResults(results);
          
          return JSON.stringify({
            message: `${matched.length}개의 상품을 찾았습니다.`,
            results: results,
            note: "데이터베이스 연결에 문제가 있어 로컬 데이터에서 검색했습니다."
          });
        } catch (fallbackError) {
          console.error("Fallback 검색도 실패:", fallbackError);
          // 오류 발생 시 빈 배열로 저장
          setLastSearchResults([]);
          return JSON.stringify({ 
            error: "상품 검색 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요.",
            results: []
          });
        }
      }
    },

    add_to_cart: (args: { product_name: string; quantity?: number }) => {
      const product = products.find(
        (p) => p.name.includes(args.product_name) || args.product_name.includes(p.name)
      );
      
      if (!product) {
        return JSON.stringify({ error: `"${args.product_name}" 상품을 찾을 수 없습니다.` });
      }
      
      const quantity = args.quantity || 1;
      addItem(product, quantity);
      
      return JSON.stringify({
        success: true,
        message: `${product.name} ${quantity}개를 장바구니에 추가했습니다.`,
        product: {
          name: product.name,
          price: product.price,
          quantity: quantity,
          total: product.price * quantity,
        },
      });
    },

    get_cart_info: () => {
      return JSON.stringify({
        totalItems: totalItems,
        totalPrice: totalPrice,
        items: items.map((item) => ({
          name: item.product.name,
          quantity: item.quantity,
          price: item.product.price,
          subtotal: item.product.price * item.quantity,
        })),
      });
    },

    get_recommendations: async (args: { category?: string }) => {
      try {
        console.log("[get_recommendations] 호출됨:", args);

        const category = args.category;
        const limit = 3; // 랜덤으로 3개 선택

        // Supabase에서 랜덤 상품 조회
        let query = supabase
          .from("products")
          .select("product_id, name, description, price, category, image_url_main, stock");

        // 카테고리가 있으면 필터링
        if (category) {
          query = query.eq("category", category);
          console.log("[get_recommendations] 카테고리 필터:", category);
        }

        const { data: allProducts, error: queryError } = await query;

        if (queryError) {
          console.error("[get_recommendations] Supabase 조회 오류:", queryError);
          // 로컬 데이터로 fallback
          console.log("[get_recommendations] 로컬 데이터로 fallback");
          let filteredProducts = products;
          
          if (category) {
            filteredProducts = products.filter((p) => p.category === category);
          }

          if (filteredProducts.length === 0) {
            return JSON.stringify({
              message: category 
                ? `${category} 카테고리에 상품이 없습니다.`
                : "추천할 상품이 없습니다.",
              results: []
            });
          }

          // 랜덤으로 3개 선택
          const shuffled = [...filteredProducts].sort(() => Math.random() - 0.5);
          const selected = shuffled.slice(0, Math.min(limit, shuffled.length));

          const results = selected.map((p) => ({
            product_id: p.id,
            name: p.name,
            description: p.description,
            price: p.price,
            category: p.category,
            image_url: p.image_url_main,
            stock: null,
          }));

          // 검색 결과를 전역 변수에 저장
          setLastSearchResults(results);

          return JSON.stringify({
            message: category
              ? `${category} 카테고리에서 추천 상품 ${selected.length}개를 찾았습니다.`
              : `추천 상품 ${selected.length}개를 찾았습니다.`,
            results: results,
            note: "데이터베이스 연결에 문제가 있어 로컬 데이터에서 추천했습니다."
          });
        }

        if (!allProducts || allProducts.length === 0) {
          return JSON.stringify({
            message: category
              ? `${category} 카테고리에 상품이 없습니다.`
              : "추천할 상품이 없습니다.",
            results: []
          });
        }

        // 랜덤으로 3개 선택
        const shuffled = [...allProducts].sort(() => Math.random() - 0.5);
        const selected = shuffled.slice(0, Math.min(limit, shuffled.length));

        const results = selected.map((p: any) => ({
          product_id: p.product_id,
          name: p.name,
          description: p.description,
          price: Number(p.price),
          category: p.category,
          image_url: p.image_url_main,
          stock: p.stock !== undefined && p.stock !== null ? Number(p.stock) : null,
        }));

        // 검색 결과를 전역 변수에 저장
        setLastSearchResults(results);

        console.log("[get_recommendations] 추천 상품 선택 완료:", selected.length, "개");

        return JSON.stringify({
          message: category
            ? `${category} 카테고리에서 추천 상품 ${selected.length}개를 찾았습니다.`
            : `추천 상품 ${selected.length}개를 찾았습니다.`,
          results: results
        });

      } catch (error) {
        console.error("[get_recommendations] 예외 오류:", error);
        return JSON.stringify({
          error: "추천 상품 조회 중 오류가 발생했습니다.",
          message: error instanceof Error ? error.message : "알 수 없는 오류"
        });
      }
    },

    create_order: async (args: { 
      product_id: string; 
      quantity: number; 
      customer_email?: string; 
      customer_name?: string;
    }) => {
      try {
        console.log("[create_order] 호출됨:", args);

        // 0. product_id가 번호 형식("1", "2" 등)이면 lastSearchResults에서 가져오기
        let actualProductId = args.product_id;
        const lastResults = getLastSearchResults();
        console.log("[create_order] lastSearchResults:", lastResults);
        
        // product_id가 숫자 문자열인지 확인 (예: "1", "2", "3")
        const numberMatch = args.product_id.match(/^(\d+)$/);
        if (numberMatch) {
          const index = parseInt(numberMatch[1], 10) - 1; // "1" -> 0, "2" -> 1
          
          if (lastResults.length === 0) {
            return JSON.stringify({
              error: "먼저 상품을 검색해주세요",
              message: "주문하려면 먼저 상품을 검색해야 합니다."
            });
          }
          
          if (index < 0 || index >= lastResults.length) {
            return JSON.stringify({
              error: "먼저 상품을 검색해주세요",
              message: `검색 결과에 ${args.product_id}번 상품이 없습니다. (검색 결과: ${lastResults.length}개)`
            });
          }
          
          actualProductId = lastResults[index].product_id;
          console.log(`[create_order] 번호 변환: "${args.product_id}" -> product_id: "${actualProductId}" (${lastResults[index].name})`);
        }

        // 1. 이메일 결정: customer_email이 있으면 그거 사용, 없으면 currentUserEmail 사용
        const email = args.customer_email || getCurrentUserEmail();
        
        // 2. 이메일이 둘 다 없으면 에러 반환
        if (!email) {
          return JSON.stringify({
            error: "이메일을 알려주세요.",
            message: "주문을 진행하려면 이메일이 필요합니다."
          });
        }

        console.log("[create_order] 사용할 이메일:", email);

        // 3. customers 테이블에서 이메일로 조회
        const { data: customerData, error: customerError } = await supabase
          .from("customers")
          .select("id, name, email")
          .eq("email", email)
          .single();

        if (customerError && customerError.code !== "PGRST116") { // PGRST116은 "not found" 에러
          console.error("[create_order] customers 조회 오류:", customerError);
          return JSON.stringify({
            error: "고객 정보 조회 중 오류가 발생했습니다.",
            message: customerError.message
          });
        }

        console.log("[create_order] customers 조회 결과:", customerData);

        // 4. 이름 결정: customers에서 찾은 이름 사용, 없으면 customer_name 사용
        let finalName: string | null = null;
        
        if (customerData?.name) {
          finalName = customerData.name;
          console.log("[create_order] customers 테이블에서 이름 찾음:", finalName);
        } else if (args.customer_name) {
          finalName = args.customer_name;
          console.log("[create_order] 파라미터에서 이름 사용:", finalName);
        }

        // 5. 이름도 없으면 에러 반환
        if (!finalName) {
          return JSON.stringify({
            error: "이름을 알려주세요.",
            message: "주문을 진행하려면 이름이 필요합니다."
          });
        }

        // 6. product_id로 products 테이블 조회 (실제 product_id 사용)
        console.log("[create_order] 상품 조회 시작, product_id:", actualProductId);
        let productData: any = null;
        let stock: number | null = null;
        
        // 먼저 Supabase에서 조회 시도
        const { data: supabaseProductData, error: productError } = await supabase
          .from("products")
          .select("product_id, name, price, stock")
          .eq("product_id", actualProductId)
          .single();

        if (supabaseProductData) {
          productData = supabaseProductData;
          stock = supabaseProductData.stock !== undefined && supabaseProductData.stock !== null 
            ? Number(supabaseProductData.stock) 
            : null;
          console.log("[create_order] Supabase에서 상품 조회 성공:", productData);
        } else if (productError && productError.code === "PGRST116") {
          // Supabase에서 찾지 못하면 로컬 products 데이터에서 찾기
          console.log("[create_order] Supabase에서 상품을 찾지 못함, 로컬 데이터에서 검색");
          const localProduct = products.find((p) => p.id === actualProductId);
          
          if (localProduct) {
            productData = {
              product_id: localProduct.id,
              name: localProduct.name,
              price: localProduct.price,
              stock: null, // 로컬 데이터에는 재고 정보가 없음
            };
            stock = null;
            console.log("[create_order] 로컬 데이터에서 상품 찾음:", productData);
          } else {
            return JSON.stringify({
              error: "상품을 찾을 수 없어요",
              message: `죄송합니다. ${actualProductId}번 상품을 찾을 수 없습니다. 다른 상품을 검색해 보시거나, 나중에 다시 시도해 주세요.`
            });
          }
        } else if (productError) {
          console.error("[create_order] products 조회 오류:", productError);
          // 로컬 데이터에서도 찾기 시도
          const localProduct = products.find((p) => p.id === actualProductId);
          
          if (localProduct) {
            productData = {
              product_id: localProduct.id,
              name: localProduct.name,
              price: localProduct.price,
              stock: null,
            };
            stock = null;
            console.log("[create_order] 오류 발생했지만 로컬 데이터에서 상품 찾음:", productData);
          } else {
            return JSON.stringify({
              error: "상품 정보 조회 중 오류가 발생했습니다.",
              message: `죄송합니다. ${productError.message || "상품 정보를 불러오는 중 문제가 발생했습니다."} 다른 상품을 검색해 보시거나, 나중에 다시 시도해 주세요.`
            });
          }
        }

        if (!productData) {
          return JSON.stringify({
            error: "상품을 찾을 수 없어요",
            message: `죄송합니다. ${actualProductId}번 상품을 찾을 수 없습니다. 다른 상품을 검색해 보시거나, 나중에 다시 시도해 주세요.`
          });
        }

        console.log("[create_order] 상품 조회 결과:", productData);

        // 7. 재고 확인: product.stock < quantity 이면 에러
        // stock 변수는 이미 위에서 정의됨
        if (stock !== null && stock !== undefined && stock < args.quantity) {
          return JSON.stringify({
            error: "재고가 부족해요",
            message: `죄송합니다. ${productData.name}의 현재 재고는 ${stock}개입니다. (주문 수량: ${args.quantity}개)`
          });
        }

        // 8. 총 금액 계산: product.price * quantity
        const totalPrice = Number(productData.price) * args.quantity;
        console.log("[create_order] 총 금액 계산:", totalPrice, "원");

        // 9. 주문 정보 객체 만들기
        const orderInfo = {
          customer_name: finalName,
          customer_email: email,
          product_id: productData.product_id,
          product_name: productData.name,
          quantity: args.quantity,
          total_price: totalPrice,
          status: 'pending' as const
        };

        console.log("[create_order] 주문 정보:", orderInfo);

        // 10. 토스페이먼츠 결제 진행
        try {
          const orderId = generateOrderId();
          const orderName = `${productData.name} ${args.quantity}개`;
          
          // 주문 정보를 sessionStorage에 저장 (결제 성공 시 사용)
          const { data: userData } = await supabase.auth.getUser();
          const userId = userData?.user?.id || null;
          
          saveOrderSession({
            orderId: orderId,
            userId: userId || "",
            amount: totalPrice,
            orderName: orderName,
            customerName: finalName,
            items: [{
              productId: productData.product_id,
              name: productData.name,
              price: Number(productData.price),
              quantity: args.quantity,
            }],
            createdAt: new Date().toISOString(),
            // 추가 정보: 재고 감소를 위해 저장
            productId: productData.product_id,
            quantity: args.quantity,
            customerId: customerData?.id || null,
          });

          console.log("[create_order] 결제 시작:", {
            amount: totalPrice,
            orderName: orderName,
            customerName: finalName,
            orderId: orderId
          });

          // 토스페이먼츠 결제창 열기 (비동기로 실행, 리다이렉트 전에 메시지 반환)
          // 주의: requestSimplePayment는 결제창을 열고 리다이렉트를 시도하므로
          // await 후의 코드는 실행되지 않을 수 있습니다.
          requestSimplePayment({
            amount: totalPrice,
            orderName: orderName,
            customerName: finalName,
            orderId: orderId,
            successUrl: `${window.location.origin}/payment/success`,
            failUrl: `${window.location.origin}/payment/fail`,
          }).catch((error) => {
            console.error("[create_order] 결제창 열기 실패:", error);
          });

          // 결제창이 열리기 전에 메시지 반환 (리다이렉트가 발생하므로 이 코드는 실행되지 않을 수 있음)
          return JSON.stringify({
            success: true,
            message: `${productData.name} ${args.quantity}개 주문을 위해 결제창을 열고 있습니다...`,
            payment_initiated: true,
            order_id: orderId,
            customer: {
              email: email,
              name: finalName,
              customer_id: customerData?.id || null,
            },
            product: {
              product_id: productData.product_id,
              name: productData.name,
              price: Number(productData.price),
              stock: stock,
            },
            order_info: orderInfo
          });

        } catch (paymentError) {
          console.error("[create_order] 결제 오류:", paymentError);
          return JSON.stringify({
            error: "결제가 취소되었습니다",
            message: paymentError instanceof Error ? paymentError.message : "결제 진행 중 오류가 발생했습니다."
          });
        }

      } catch (error) {
        console.error("[create_order] 예외 오류:", error);
        return JSON.stringify({
          error: "주문 생성 중 오류가 발생했습니다.",
          message: error instanceof Error ? error.message : "알 수 없는 오류"
        });
      }
    },

    get_orders: async (args: { customer_email?: string }) => {
      try {
        console.log("[get_orders] 호출됨:", args);

        // 1. 이메일 결정: customer_email이 있으면 사용, 없으면 currentUserEmail 사용
        const email = args.customer_email || getCurrentUserEmail();
        
        // 2. 이메일 없으면 에러
        if (!email) {
          return JSON.stringify({
            error: "이메일을 알려주세요",
            message: "주문 내역을 조회하려면 이메일이 필요합니다."
          });
        }

        console.log("[get_orders] 사용할 이메일:", email);

        // 3. orders 테이블에서 이메일로 조회
        // 먼저 customers 테이블에서 이메일로 customer_id 찾기
        const { data: customerData, error: customerError } = await supabase
          .from("customers")
          .select("id")
          .eq("email", email)
          .single();

        let ordersData: any[] | null = null;
        let ordersError: any = null;

        if (customerData?.id) {
          // customer_id로 orders 조회
          console.log("[get_orders] customer_id로 조회:", customerData.id);
          const result = await supabase
            .from("orders")
            .select("order_id, order_name, customer_name, amount, status, payment_key, items, created_at")
            .eq("customer_id", customerData.id)
            .order("created_at", { ascending: false }); // 4. 최신 주문이 먼저 보이게 정렬
          
          ordersData = result.data;
          ordersError = result.error;
        } else {
          // customer_id가 없으면 customer_name으로 조회 시도 (이메일이 customer_name에 저장된 경우)
          console.log("[get_orders] customer_id 없음, customer_name으로 조회 시도");
          const result = await supabase
            .from("orders")
            .select("order_id, order_name, customer_name, amount, status, payment_key, items, created_at")
            .eq("customer_name", email)
            .order("created_at", { ascending: false });
          
          ordersData = result.data;
          ordersError = result.error;
        }

        if (ordersError) {
          console.error("[get_orders] orders 조회 오류:", ordersError);
          return JSON.stringify({
            error: "주문 내역 조회 중 오류가 발생했습니다.",
            message: ordersError.message
          });
        }

        // 5. 주문 없으면
        if (!ordersData || ordersData.length === 0) {
          return JSON.stringify({
            message: "주문 내역이 없어요",
            orders: []
          });
        }

        // 6. 주문 있으면 리스트 형태로 보기 좋게 표시
        const formattedOrders = ordersData.map((order: any, index: number) => ({
          번호: index + 1,
          주문번호: order.order_id,
          주문명: order.order_name,
          고객명: order.customer_name || "미입력",
          금액: new Intl.NumberFormat("ko-KR").format(Number(order.amount)) + "원",
          상태: order.status,
          주문일시: new Date(order.created_at).toLocaleString("ko-KR"),
          상품목록: Array.isArray(order.items) 
            ? order.items.map((item: any) => `${item.name} x ${item.quantity}`).join(", ")
            : "상품 정보 없음"
        }));

        console.log("[get_orders] 조회 성공:", ordersData.length, "개 주문");

        return JSON.stringify({
          message: `총 ${ordersData.length}개의 주문 내역이 있습니다.`,
          orders: formattedOrders,
          total_count: ordersData.length
        });

      } catch (error) {
        console.error("[get_orders] 예외 오류:", error);
        return JSON.stringify({
          error: "주문 내역 조회 중 오류가 발생했습니다.",
          message: error instanceof Error ? error.message : "알 수 없는 오류"
        });
      }
    },
  };

  // 메시지 추가 시 스크롤을 맨 아래로
  useEffect(() => {
    if (isOpen && scrollAreaRef.current) {
      const scrollContainer = scrollAreaRef.current.querySelector('[data-radix-scroll-area-viewport]');
      if (scrollContainer) {
        scrollContainer.scrollTop = scrollContainer.scrollHeight;
      }
    }
  }, [messages, isOpen]);

  // 채팅창 열릴 때 입력창 포커스
  useEffect(() => {
    if (isOpen && inputRef.current) {
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, [isOpen]);

  // Function Calling을 위한 함수 정의 스키마
  const functions = [
    {
      name: "get_product_info",
      description: "상품 이름이나 ID로 상품의 상세 정보를 조회합니다.",
      parameters: {
        type: "object",
        properties: {
          product_name: {
            type: "string",
            description: "상품 이름 (예: 치즈 피자, 페퍼로니 피자)",
          },
          product_id: {
            type: "string",
            description: "상품 ID (예: 1, 2, 3)",
          },
        },
      },
    },
    {
      name: "search_products",
      description: "사용자가 상품 이름을 말하면 Supabase 데이터베이스에서 상품을 검색합니다. 고객이 특정 상품을 찾거나 검색할 때 사용합니다.",
      parameters: {
        type: "object",
        properties: {
          product_name: {
            type: "string",
            description: "검색할 상품 이름 (예: 치즈 피자, 페퍼로니, 불고기)",
          },
        },
        required: ["product_name"],
      },
    },
    {
      name: "add_to_cart",
      description: "상품을 장바구니에 추가합니다. 고객이 주문하고 싶어할 때 사용합니다.",
      parameters: {
        type: "object",
        properties: {
          product_name: {
            type: "string",
            description: "장바구니에 추가할 상품 이름",
          },
          quantity: {
            type: "number",
            description: "추가할 수량 (기본값: 1)",
          },
        },
        required: ["product_name"],
      },
    },
    {
      name: "get_cart_info",
      description: "현재 장바구니에 담긴 상품 목록과 총 금액을 조회합니다.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "create_order",
      description: "상품을 주문하고 결제를 진행합니다.",
      parameters: {
        type: "object",
        properties: {
          product_id: {
            type: "string",
            description: "상품 ID (예: '1', '2', '3'). AI가 '1번'이라고 하면 숫자로 변환해서 전달 (예: '1'). 고객이 번호를 말하지 않으면 대화로 물어보세요.",
          },
          quantity: {
            type: "number",
            description: "주문 수량 (예: AI가 '2개'라고 하면 2로 변환). 고객이 수량을 말하지 않으면 대화로 물어보세요.",
          },
          customer_email: {
            type: "string",
            description: "고객 이메일 (선택사항). AI가 물어봐서 받은 이메일. 없으면 자동으로 로그인한 사용자 이메일 사용. 고객이 이메일을 말하지 않으면 대화로 물어보세요.",
          },
          customer_name: {
            type: "string",
            description: "고객 이름 (선택사항). AI가 물어봐서 받은 이름. customers 테이블에 이메일이 없을 때만 사용. 고객이 이름을 말하지 않으면 대화로 물어보세요.",
          },
        },
        required: [],
      },
    },
    {
      name: "get_orders",
      description: "주문 내역을 조회합니다.",
      parameters: {
        type: "object",
        properties: {
          customer_email: {
            type: "string",
            description: "고객 이메일 (선택사항). AI가 물어봐서 받은 이메일. 없으면 자동으로 로그인한 사용자 이메일 사용. 고객이 이메일을 말하지 않으면 대화로 물어보세요.",
          },
        },
        required: [],
      },
    },
    {
      name: "get_recommendations",
      description: "고객에게 상품을 추천할 때 사용합니다. 고객이 '추천해줘', '뭐가 좋아?', '인기 상품 보여줘', '베스트셀러 추천', '트렌드 상품 알려줘' 등 추천을 요청하거나, 특정 카테고리의 상품을 원할 때 사용하세요. 랜덤으로 3개의 상품을 추천합니다.",
      parameters: {
        type: "object",
        properties: {
          category: {
            type: "string",
            description: "카테고리 (선택사항). 고객이 특정 카테고리를 언급하면 해당 카테고리에서 추천, 없으면 전체 상품에서 랜덤으로 추천합니다. '베스트셀러', '트렌드', '매니아' 중 하나.",
            enum: ["베스트셀러", "트렌드", "매니아"]
          },
        },
        required: [],
      },
    },
  ];

  const callOpenAI = async (
    userInput: string,
    conversationHistory: Message[],
    functionCallHistory: Array<{ role: string; name?: string; content?: string | null; function_call?: any }> = [],
    lastSearchResults?: SearchResult[]
  ): Promise<{ response: string; searchResults?: SearchResult[] }> => {
    try {
      // 대화 히스토리를 OpenAI 형식으로 변환
      const messages = conversationHistory
        .filter((msg) => msg.sender !== "bot" || !msg.text.includes("현재 판매 중인 상품 목록"))
        .map((msg) => ({
          role: msg.sender === "user" ? "user" : "assistant",
          content: msg.text,
        }));

      // 함수 호출 히스토리 추가 (재귀 호출 시에는 userInput을 다시 추가하지 않음)
      const allMessages = functionCallHistory.length > 0
        ? [
            ...messages,
            ...functionCallHistory,
          ]
        : [
            ...messages,
            { role: "user" as const, content: userInput },
          ];

      // 시스템 프롬프트 동적 생성 (currentUserEmail에 따라)
      const currentUserEmail = getCurrentUserEmail();
      
      // 디버깅: currentUserEmail 값 확인
      console.log("[시스템 프롬프트 생성] currentUserEmail:", currentUserEmail);
      
      let systemPrompt = `당신은 도윤이의 피자가게의 친절한 고객 상담 챗봇입니다.

고객의 질문에 친절하고 도움이 되는 답변을 해주세요. 상품 정보, 주문, 배달 등에 대해 안내할 수 있습니다.

**함수 사용 가이드:**
- 고객이 상품을 주문하고 싶어하면: add_to_cart 함수를 사용하여 장바구니에 추가해주세요.
- 고객이 특정 상품 이름을 말하거나 검색을 요청하면: search_products 함수를 사용하여 Supabase 데이터베이스에서 상품을 검색하세요. (예: "치즈 피자 찾아줘", "페퍼로니 있어?", "불고기 피자 검색해줘", "고구마 피자")
- 고객이 추천을 요청하면: get_recommendations 함수를 사용하여 랜덤으로 3개의 상품을 추천해주세요. (예: "추천해줘", "뭐가 좋아?", "인기 상품 보여줘", "베스트셀러 추천", "트렌드 상품 알려줘", "매니아 상품 추천")
- 상품의 상세 정보가 필요하면: get_product_info 함수를 사용하세요.
- 장바구니 정보가 필요하면: get_cart_info 함수를 사용하세요.

**중요:**
- search_products 함수의 결과를 받으면, results 배열에 있는 상품들을 친절하게 소개해주세요.
- get_recommendations 함수의 결과를 받으면, "이런 상품 어떠세요?"라는 멘트와 함께 results 배열에 있는 추천 상품들을 친절하게 소개해주세요.
- results가 비어있거나 error가 있으면, 고객에게 친절하게 다른 상품을 찾아보거나 도와드릴 수 있는 다른 방법을 제안해주세요.
- 함수 결과의 message 필드를 참고하되, 고객에게는 더 자연스럽고 친절한 말투로 전달해주세요.

**번호 인식 규칙 (create_order 함수 사용 시):**
- 고객이 "1번", "첫 번째", "첫번째"라고 하면: lastSearchResults[0]의 product_id를 product_id로 사용하세요.
- 고객이 "2번", "두 번째", "두번째"라고 하면: lastSearchResults[1]의 product_id를 product_id로 사용하세요.
- 고객이 "3번", "세 번째", "세번째"라고 하면: lastSearchResults[2]의 product_id를 product_id로 사용하세요.
- 이와 같이 "N번", "N번째" 형식으로 말하면 lastSearchResults[N-1]의 product_id를 사용하세요.
- 예외: lastSearchResults가 비어있거나 해당 인덱스에 상품이 없으면, "먼저 상품을 검색해주세요"라고 안내하세요.

**수량 인식 규칙 (create_order 함수 사용 시):**
- 고객이 "2개", "두 개", "두개"라고 하면: quantity를 2로 설정하세요.
- 고객이 "3개", "세 개", "세개"라고 하면: quantity를 3으로 설정하세요.
- 고객이 "1개", "한 개", "한개"라고 하면: quantity를 1로 설정하세요.
- 이와 같이 "N개", "N 개" 형식으로 말하면 quantity를 N으로 변환하세요.
- 숫자 한글 표현도 인식하세요: "하나"=1, "둘"=2, "셋"=3, "넷"=4, "다섯"=5 등

**예외 처리:**
- create_order 함수를 호출하기 전에 lastSearchResults가 비어있는지 확인하세요.
- lastSearchResults가 비어있거나 고객이 말한 번호에 해당하는 상품이 없으면, "먼저 상품을 검색해주세요"라고 안내하세요.`;

      // currentUserEmail에 따른 추가 지시사항
      if (currentUserEmail) {
        // 로그인 상태
        systemPrompt += `\n\n**고객 정보:**
- 사용자 이메일은 이미 확인되었습니다: ${currentUserEmail}
- 이메일을 다시 묻지 마세요.
- customers 테이블에 이 이메일이 없으면 이름만 물어보세요.`;
        console.log("[시스템 프롬프트] 로그인 상태로 설정됨");
      } else {
        // 비로그인 상태
        systemPrompt += `\n\n**고객 정보:**
- 주문할 때 이메일을 먼저 물어보세요.
- 그 이메일로 customers 테이블을 조회해서 고객 정보가 없으면 이름도 물어보세요.`;
        console.log("[시스템 프롬프트] 비로그인 상태로 설정됨");
      }
      
      // 디버깅: 생성된 시스템 프롬프트 전체 출력
      console.log("[시스템 프롬프트 전체 내용]:\n", systemPrompt);

      // 개발 환경에서는 프록시를 통해, 프로덕션에서는 직접 호출
      const apiUrl = import.meta.env.DEV 
        ? "/api/openai/v1/chat/completions"
        : "https://api.openai.com/v1/chat/completions";
      
      const response = await fetch(apiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          messages: [
            { role: "system", content: systemPrompt },
            ...allMessages,
          ],
          functions: functions,
          function_call: "auto",
          temperature: 0.7,
          max_tokens: 500,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const errorMessage = errorData.error?.message || response.statusText;
        console.error("OpenAI API 오류 상세:", {
          status: response.status,
          statusText: response.statusText,
          error: errorData,
        });
        throw new Error(`OpenAI API 오류 (${response.status}): ${errorMessage}`);
      }

      const data = await response.json();
      const message = data.choices[0]?.message;

      // 함수 호출이 필요한 경우
      if (message?.function_call) {
        const functionName = message.function_call.name;
        const functionArgs = JSON.parse(message.function_call.arguments || "{}");
        
        console.log("함수 호출:", functionName, functionArgs);

        // 함수 실행
        const functionToCall = availableFunctions[functionName as keyof typeof availableFunctions];
        if (functionToCall) {
          // async 함수인지 확인하고 처리
          const functionResult = await (functionToCall as any)(functionArgs);
          
          // search_products 또는 get_recommendations 함수 결과에서 검색 결과 추출
          let extractedSearchResults: SearchResult[] | undefined;
          if (functionName === "search_products" || functionName === "get_recommendations") {
            try {
              const parsed = JSON.parse(functionResult);
              if (parsed.results && Array.isArray(parsed.results)) {
                extractedSearchResults = parsed.results.map((r: any) => ({
                  product_id: r.product_id,
                  name: r.name,
                  description: r.description,
                  price: r.price,
                  category: r.category,
                  image_url: r.image_url || products.find(p => p.id === r.product_id || p.name === r.name)?.image_url_main,
                  stock: r.stock !== undefined ? r.stock : null,
                }));
              }
            } catch (e) {
              console.error("검색 결과 파싱 오류:", e);
            }
          }
          
          // 함수 결과를 다시 AI에 전달
          const newFunctionCallHistory = [
            ...functionCallHistory,
            { role: "assistant" as const, content: null, function_call: message.function_call },
            {
              role: "function" as const,
              name: functionName,
              content: functionResult,
            },
          ];

          // 재귀적으로 다시 호출하여 최종 응답 받기
          const result = await callOpenAI(userInput, conversationHistory, newFunctionCallHistory, extractedSearchResults);
          return result;
        } else {
          return { response: "죄송합니다. 요청하신 기능을 처리할 수 없습니다." };
        }
      }

      return { 
        response: message?.content || "죄송합니다. 응답을 생성할 수 없습니다.",
        searchResults: lastSearchResults
      };
    } catch (error) {
      console.error("OpenAI API 호출 오류:", error);
      if (error instanceof Error) {
        throw new Error(error.message);
      }
      throw error;
    }
  };

  const handleSend = async () => {
    if (!inputValue.trim() || isLoading) return;

    const userInput = inputValue.trim();
    
    // 사용자 메시지 추가
    const userMessage: Message = {
      id: Date.now().toString(),
      text: userInput,
      sender: "user",
      timestamp: new Date(),
    };
    setMessages((prev) => [...prev, userMessage]);
    setInputValue("");
    setIsLoading(true);

    // "테스트" 키워드 체크
    if (userInput === "테스트") {
      // 상품 이름 목록 생성
      const productNames = products.map((product, index) => 
        `${index + 1}. ${product.name}`
      ).join("\n");
      
      const botMessage: Message = {
        id: (Date.now() + 1).toString(),
        text: `현재 판매 중인 상품 목록입니다:\n\n${productNames}\n\n총 ${products.length}개의 상품이 있습니다.`,
        sender: "bot",
        timestamp: new Date(),
      };
      setMessages((prev) => [...prev, botMessage]);
      setIsLoading(false);
    } else {
      // OpenAI API 호출
      if (!OPENAI_API_KEY) {
        const errorMessage: Message = {
          id: (Date.now() + 1).toString(),
          text: "OpenAI API 키가 설정되지 않았습니다. .env 파일에 VITE_OPENAI_API_KEY를 설정해주세요.",
          sender: "bot",
          timestamp: new Date(),
        };
        setMessages((prev) => [...prev, errorMessage]);
        setIsLoading(false);
        return;
      }

      try {
        const { response: botResponse, searchResults } = await callOpenAI(userInput, messages);
        
        const botMessage: Message = {
          id: (Date.now() + 1).toString(),
          text: botResponse,
          sender: "bot",
          timestamp: new Date(),
          searchResults: searchResults,
        };
        setMessages((prev) => [...prev, botMessage]);
      } catch (error) {
        let errorText = "죄송합니다. 일시적인 오류가 발생했습니다. 잠시 후 다시 시도해주세요.";
        
        if (error instanceof Error) {
          console.error("상세 오류:", error.message);
          // CORS 오류 체크
          if (error.message.includes("CORS") || error.message.includes("Failed to fetch")) {
            errorText = "CORS 오류가 발생했습니다. 브라우저 콘솔을 확인해주세요. 백엔드 프록시를 통해 API를 호출해야 할 수 있습니다.";
          } else if (error.message.includes("401") || error.message.includes("Unauthorized")) {
            errorText = "API 키가 유효하지 않습니다. API 키를 확인해주세요.";
          } else if (error.message.includes("429")) {
            errorText = "API 사용량 한도를 초과했습니다. 잠시 후 다시 시도해주세요.";
          } else if (error.message.includes("OpenAI API 오류")) {
            errorText = error.message;
          }
        }
        
        const errorMessage: Message = {
          id: (Date.now() + 1).toString(),
          text: errorText,
          sender: "bot",
          timestamp: new Date(),
        };
        setMessages((prev) => [...prev, errorMessage]);
      } finally {
        setIsLoading(false);
      }
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const formatTime = (date: Date) => {
    return date.toLocaleTimeString("ko-KR", {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <>
      {/* 채팅 버튼 (오른쪽 아래 고정) */}
      <Button
        onClick={() => setIsOpen(!isOpen)}
        className={cn(
          "fixed bottom-6 right-6 z-50 h-14 w-14 rounded-full shadow-lg hover:shadow-xl transition-all duration-300",
          isOpen ? "hidden" : "flex items-center justify-center"
        )}
        size="icon"
      >
        <MessageCircle className="h-6 w-6" />
      </Button>

      {/* 채팅창 */}
      {isOpen && (
        <div className="fixed bottom-6 right-6 z-50 w-96 h-[600px] bg-background border border-border rounded-lg shadow-2xl flex flex-col overflow-hidden">
          {/* 헤더 */}
          <div className="bg-primary text-primary-foreground p-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <MessageCircle className="h-5 w-5" />
              <h3 className="font-semibold">고객 상담</h3>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-primary-foreground hover:bg-primary-foreground/20"
              onClick={() => setIsOpen(false)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>

          {/* 메시지 영역 */}
          <ScrollArea className="flex-1 p-4" ref={scrollAreaRef}>
            <div className="space-y-4">
              {messages.map((message) => (
                <div key={message.id} className="space-y-2">
                  <div
                    className={cn(
                      "flex",
                      message.sender === "user" ? "justify-end" : "justify-start"
                    )}
                  >
                    <div
                      className={cn(
                        "max-w-[80%] rounded-lg px-4 py-2",
                        message.sender === "user"
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-foreground"
                      )}
                    >
                      <p className="text-sm whitespace-pre-wrap break-words">
                        {message.text}
                      </p>
                      <p
                        className={cn(
                          "text-xs mt-1",
                          message.sender === "user"
                            ? "text-primary-foreground/70"
                            : "text-muted-foreground"
                        )}
                      >
                        {formatTime(message.timestamp)}
                      </p>
                    </div>
                  </div>
                  
                  {/* 검색 결과 카드 / 추천 상품 카드 */}
                  {message.searchResults && message.searchResults.length > 0 && (
                    <div className="flex justify-start">
                      <div className="max-w-[95%] w-full">
                        {/* 추천 상품인 경우 멘트 추가 */}
                        {(message.text.includes("추천") || message.text.includes("어떠세요") || message.text.includes("추천 상품")) && (
                          <p className="text-sm font-semibold text-foreground mb-3">이런 상품 어떠세요?</p>
                        )}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
                          {message.searchResults.map((result, index) => {
                            const product = products.find(
                              (p) => p.id === result.product_id || p.name === result.name
                            );
                            const imageUrl = result.image_url || product?.image_url_main;
                            const stock = result.stock ?? null; // 재고 수량 (없으면 null)
                            
                            return (
                              <div
                                key={result.product_id}
                                className="bg-card border border-border rounded-lg overflow-hidden shadow-sm hover:shadow-lg transition-all duration-200 hover:scale-[1.02]"
                              >
                                {/* 번호 배지 */}
                                <div className="absolute top-2 left-2 z-10 bg-primary text-primary-foreground rounded-full w-8 h-8 flex items-center justify-center text-sm font-bold shadow-md">
                                  {index + 1}
                                </div>
                                
                                {/* 상품 이미지 */}
                                {imageUrl && (
                                  <div className="relative aspect-[4/3] overflow-hidden bg-muted">
                                    <img
                                      src={imageUrl}
                                      alt={result.name}
                                      className="w-full h-full object-cover"
                                    />
                                  </div>
                                )}
                                
                                {/* 상품 정보 */}
                                <div className="p-4">
                                  <h4 className="font-bold text-base mb-2 text-foreground line-clamp-2">
                                    {result.name}
                                  </h4>
                                  
                                  {/* 가격 */}
                                  <div className="mb-2">
                                    <span className="text-xl font-bold text-primary">
                                      {new Intl.NumberFormat("ko-KR").format(result.price)}원
                                    </span>
                                  </div>
                                  
                                  {/* 재고 수량 */}
                                  <div className="mb-3">
                                    <div className="flex items-center gap-2">
                                      <span className="text-xs text-muted-foreground">재고:</span>
                                      {stock !== null ? (
                                        <span className={cn(
                                          "text-sm font-semibold",
                                          stock > 10 ? "text-green-600" : stock > 0 ? "text-orange-600" : "text-red-600"
                                        )}>
                                          {new Intl.NumberFormat("ko-KR").format(stock)}개
                                        </span>
                                      ) : (
                                        <span className="text-sm text-muted-foreground">확인 필요</span>
                                      )}
                                    </div>
                                  </div>
                                  
                                  {/* 장바구니 담기 버튼 */}
                                  <Button
                                    variant="default"
                                    size="sm"
                                    className="w-full"
                                    onClick={() => {
                                      if (product) {
                                        addItem(product, 1);
                                        toast({
                                          title: "장바구니에 담았어요",
                                          description: `${result.name}을(를) 추가했습니다.`,
                                        });
                                      } else {
                                        // Supabase에서 가져온 상품인 경우 로컬 products에서 찾기
                                        const foundProduct = products.find(
                                          (p) => p.id === result.product_id || p.name === result.name
                                        );
                                        if (foundProduct) {
                                          addItem(foundProduct, 1);
                                          toast({
                                            title: "장바구니에 담았어요",
                                            description: `${result.name}을(를) 추가했습니다.`,
                                          });
                                        }
                                      }
                                    }}
                                  >
                                    <ShoppingCart className="h-4 w-4 mr-2" />
                                    장바구니 담기
                                  </Button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ))}
              {/* 로딩 인디케이터 */}
              {isLoading && (
                <div className="flex justify-start">
                  <div className="bg-muted text-foreground max-w-[80%] rounded-lg px-4 py-2">
                    <div className="flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <p className="text-sm text-muted-foreground">답변을 생성하고 있습니다...</p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </ScrollArea>

          {/* 입력 영역 */}
          <div className="border-t border-border p-4">
            <div className="flex gap-2">
              <Input
                ref={inputRef}
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyPress={handleKeyPress}
                placeholder="메시지를 입력하세요..."
                className="flex-1"
              />
              <Button
                onClick={handleSend}
                disabled={!inputValue.trim() || isLoading}
                size="icon"
                className="h-10 w-10"
              >
                {isLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default ChatWidget;

