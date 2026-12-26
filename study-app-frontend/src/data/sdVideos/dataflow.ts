import { board, link, listing, node, note, points } from "./kit";
import type { SdVideo } from "./types";

export const orderEvents: SdVideo = {
  title: "Connect the services behind an order",
  intro: "One order, four things to do. Which ones should the customer wait for? That's the whole question.",
  chapters: [
    { name: "API", scenes: [listing("API",
      ["POST /orders { items, payment_token }", "The customer places an order."],
      ["  -> 202 { order_id }", "We answer accepted. The order is real, but not finished yet."],
      ["GET  /orders/{id} -> status", "And they can check on it."],
      ["", ""],
      ["order service calls:  POST /charges", "Behind the scenes, the order service calls payment directly, and waits for the answer."],
      ["  Idempotency-Key: order_id", "It sends the order's id as a key, so trying again never charges twice."],
      ["", ""],
      ["then it publishes:    OrderPlaced", "Once it's paid, it announces one thing: an order was placed."],
      ["  { order_id, items, total }", "The message carries what the others need, so they don't have to call back and ask."],
    )], sayThis: { quote: "I call when I need the answer now. I send a message when I don't.", say: "Here's the rule to say out loud: I call when I need the answer now. I send a message when I don't." } },
    { name: "Trade-offs", scenes: [points("Defend the split",
      ["Payment is a call: we can't go on without it", "Payment is a call. We can't accept an order without knowing if it was paid."],
      ["Stock, email, analytics are messages", "Stock, email and analytics are messages. If email is down, the order must still go through."],
      ["Add a new one without touching orders", "And next year, a rewards service can listen too. Nobody has to change the order service."],
      ["Cost: stock is right a moment later", "The cost is that things happen a moment later. Stock might be a second behind."],
      ["Cost: a message can arrive twice", "And a message can arrive twice, so everyone checks the order id, and skips what they've already done."],
    )], sayThis: { quote: "Four direct calls would be simpler, but one slow service would fail every order.", say: "Then compare it with the other way: four direct calls would be simpler, but one slow service would fail every order." } },
    { name: "Full design", scenes: [board(
      ["Follow one order. The customer sends it to the order service.", node("cust", "Customer", 0, 1), node("order", "Order\nservice", 1, 1), link("cust", "order", "1")],
      ["The order service calls payment, and waits.", node("pay", "Payment", 1, 0, "red"), link("order", "pay", "2. wait", "red")],
      ["Paid. So it saves the order, puts one message on the queue, and tells the customer it's accepted.", node("queue", "Queue", 2, 1, "blue"), link("order", "queue", "3", "blue"), note("one message: OrderPlaced", "blue")],
      ["Three services pick it up, each at its own speed. Stock goes down, the receipt goes out, and the numbers are counted.", node("stock", "Stock", 3, 0, "green"), node("mail", "Email", 3, 1, "green"), node("stats", "Analytics", 3, 2, "green"), link("queue", "stock", "", "green"), link("queue", "mail", "4", "green"), link("queue", "stats", "", "green")],
      ["If email stops working, its messages wait. When it comes back, the receipts go out, and no order was lost."],
      ["Compare it with yours. For every arrow, can you say why it's a call, or why it's a message?", note("red: we wait for it. green: it can happen later.", "ink")],
    )] },
  ],
};
