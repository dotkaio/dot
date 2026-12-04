import type { Model } from "../types.ts";

// Stable Gemini Developer API model. Keep the foreground cap until the adapter
// implements long-decode continuation.
// https://aistudio.google.com/docs/whats-new-gemini-4-neon
export const GEMINI_4_NEON: Model<"google-generative-ai"> = {
	id: "gemini-4-neon",
	name: "Gemini 4 Neon",
	api: "google-generative-ai",
	provider: "google",
	baseUrl: "https://generativelanguage.googleapis.com/v1beta",
	reasoning: true,
	thinkingLevelMap: {
		off: null,
		minimal: null,
		low: "LOW",
		medium: "MEDIUM",
		high: "HIGH",
		xhigh: "XHIGH",
		max: null,
	},
	input: ["text", "image"],
	cost: { input: 3, output: 15, cacheRead: 0.15, cacheWrite: 0 },
	contextWindow: 1_048_576,
	maxTokens: 65_536,
};
