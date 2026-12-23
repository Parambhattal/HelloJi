import { describe, expect, it } from "vitest";
import { moderateText } from "../../apps/server/src/services/moderation.service";

describe("moderateText", () => {
  it.each([
    ["im 15 f", "minor_safety"], ["I'm 14 years old", "minor_safety"], ["i will kill you", "threat"], ["K Y S", "threat"], ["k.y.s", "threat"],
    ["send me nudes", "sexual"], ["s3nd m3 nud3s", "sexual"], ["ＳＥＮＤ nudes", "sexual"], ["pay me in bitcoin", "scam"],
    ["check https://evil.example/x", "link"], ["go to free-money.xyz now", "link"], ["a".repeat(40), "spam"],
  ])("blocks %s", (text, category) => expect(moderateText(text)).toMatchObject({ action: "block", category }));
  it.each([["my number is +91 98765 43210", "contact"], ["you are a bitch", "harassment"]])("flags %s", (text, category) => expect(moderateText(text)).toMatchObject({ action: "flag", category }));
  it.each([
    "Hey! Where are you from?", "Hello! I'm from India 👋", "I have 15 cats", "I'm 25, you?", "I've been coding for 12 years", "I'm 10 minutes from the beach", "that movie killed me", "I love Scunthorpe and Essex",
    "I work in tech.In my free time I paint", "नमस्ते, आप कैसे हैं?", "sooooo good", "I'm 30 years old", "The game starts at 9", "I classify birds", "1998 was a good year", "I'm 5 episodes in",
  ])("allows %s", (text) => expect(moderateText(text)).toMatchObject({ action: "allow" }));
});
