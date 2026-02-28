export interface OrderItemPayload {
  productId: string;
  name: string;
  price: number;
  quantity: number;
}

export interface OrderSessionPayload {
  orderId: string;
  userId: string;
  amount: number;
  orderName: string;
  customerName?: string;
  items: OrderItemPayload[];
  createdAt: string;
  // 재고 감소를 위한 추가 정보
  productId?: string;
  quantity?: number;
  customerId?: string | null;
}

export interface OrderRecord extends OrderSessionPayload {
  id: string;
  status: string;
  paymentKey?: string | null;
}


