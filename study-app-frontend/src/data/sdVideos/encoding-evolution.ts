import { board, link, listing, node, note, points } from "./kit";
import type { SdVideo } from "./types";

export const orderSchema: SdVideo = {
  title: "Change a schema without breaking old apps",
  intro: "We're adding a gift message to orders, while old versions of the app stay out there for months. Let's do it safely.",
  chapters: [
    { name: "Data model", scenes: [
      listing("order.proto",
        ["message Order {", "I'd use Protobuf. You write the shape of an order in one file."],
        ["  string order_id       = 1;", "Each field has a number. That number is what travels, not the name."],
        ["  string user_id        = 2;", "The user is two."],
        ["  repeated Item items   = 3;", "The items are three, each with a product and a quantity."],
        ["  int64  total_cents    = 4;", "The total is four, in whole cents."],
        ["  int64  created_at     = 5;", "And five is when it was placed."],
        ["  optional string gift_message = 6;", "Now the new field. It gets the next number, six, and it's optional."],
        ["}", "That's the whole change."],
      ),
      points("Rules that keep it safe",
        ["Never reuse or change a number", "Four rules keep this safe. Never reuse a number, or change one."],
        ["Only add optional fields", "Only add fields that are optional."],
        ["Have a default for when it's missing", "Decide what it means when it's missing. Here, it's simply no gift message."],
        ["Never change a type", "And never change a field's type."],
      ),
    ], sayThis: { quote: "The number is the contract. Names can change, numbers can't.", say: "Say it like this: the number is the contract. Names can change, numbers can't." } },
    { name: "Trade-offs", scenes: [points("Protobuf or JSON?",
      ["Protobuf: smaller, and the shape is written down", "Protobuf is smaller, and the shape is written down and checked."],
      ["Cost: you can't read it by eye", "The cost is that you can't read it by eye, and you need a build step."],
      ["JSON: easy to read, nothing enforced", "JSON is easy to read, but nothing stops two teams from using the same name for different things."],
      ["New code must read old orders", "Whatever you pick, two things must work. New code reads old orders, because old rows stay forever. That's backward compatible."],
      ["Old apps must read new orders", "And old apps read new orders, by skipping what they don't know. That's forward compatible."],
    )], sayThis: { quote: "I need both directions, because old rows and old apps both stay around.", say: "Tie it to the problem: I need both directions, because old rows and old apps both stay around." } },
    { name: "Full design", scenes: [board(
      ["Here's how it all works together. The schema file is the one source of truth, and the backend is built from it.", node("schema", "Schema\nfile", 1, 0, "blue"), node("back", "Backend", 1, 1), link("schema", "back", "", "blue")],
      ["A new app sends an order with field six.", node("newer", "New app", 0, 0, "green"), link("newer", "back", "1", "green")],
      ["The backend saves it, next to years of orders that never had that field.", node("db", "Orders", 3, 1), link("back", "db", "2. save")],
      ["Reading an old order just gives no gift message. Nothing had to be rewritten.", note("old order: field 6 is missing, so no message", "ink")],
      ["Then an old app opens the new order. It sees field six, doesn't know it, skips it, and shows the rest.", node("old", "Old app", 0, 2, "red"), link("back", "old", "3", "red"), note("old app: skips field 6, shows the rest", "red")],
      ["So we ship the backend first, then the new app, and nobody is forced to update."],
      ["Compare it with yours. Did you cover both directions, and say which goes first?"],
    )] },
  ],
};
