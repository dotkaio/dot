import { afterEach, describe, expect, it, vi } from "vitest";
import { stream, streamSimple } from "../src/api/google-generative-ai.ts";
import { convertMessages } from "../src/api/google-shared.ts";
import { GEMINI_4_NEON } from "../src/providers/google-neon.ts";
import type { Context, ThinkingLevel, ToolResultMessage } from "../src/types.ts";

const context: Context = {
	systemPrompt: "You are concise.",
	messages: [{ role: "user", content: "Read the fixture.", timestamp: 1 }],
	tools: [
		{
			name: "read",
			description: "Read a fixture",
			parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
		},
	],
};

function mockStream(...chunks: unknown[]) {
	const fetchMock = vi.fn(async (_input: unknown, _init?: RequestInit) => {
		return new Response(chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join(""), {
			status: 200,
			headers: { "content-type": "text/event-stream" },
		});
	});
	vi.stubGlobal("fetch", fetchMock);
	return fetchMock;
}

const done = { candidates: [{ content: { parts: [{ text: "ok" }] }, finishReason: "STOP" }] };
const key = "offline-fixture-key";

describe("Gemini 4 Neon", () => {
	afterEach(() => vi.unstubAllGlobals());

	it.each<[ThinkingLevel | undefined, string]>([
		[undefined, "LOW"],
		["minimal", "LOW"],
		["low", "LOW"],
		["medium", "MEDIUM"],
		["high", "HIGH"],
		["xhigh", "XHIGH"],
		["max", "XHIGH"],
	])("serializes reasoning %s as %s using the actual SDK", async (reasoning, level) => {
		const fetchMock = mockStream(done);
		const result = await streamSimple(GEMINI_4_NEON, context, {
			apiKey: key,
			reasoning,
			temperature: 999,
			maxTokens: 999_999,
		}).result();
		expect(result.stopReason, result.errorMessage).toBe("stop");
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, request] = fetchMock.mock.calls[0];
		expect(String(url)).toContain("gemini-4-neon:streamGenerateContent");
		const payload = JSON.parse(String(request?.body));
		expect(payload.generationConfig.thinkingConfig).toEqual({
			thinkingLevel: level,
			includeThoughts: Boolean(reasoning),
		});
		expect(payload.generationConfig.maxOutputTokens).toBe(65_536);
		expect(payload.generationConfig).not.toHaveProperty("temperature");
		expect(payload.generationConfig.thinkingConfig).not.toHaveProperty("thinkingBudget");
		expect(payload.tools[0].functionDeclarations[0].name).toBe("read");
	});

	it("rejects a legacy budget before calling fetch", async () => {
		const fetchMock = mockStream(done);
		const result = await stream(GEMINI_4_NEON, context, {
			apiKey: key,
			thinking: { enabled: true, budgetTokens: 0 },
		}).result();
		expect(result.stopReason).toBe("error");
		expect(result.errorMessage).toContain("thinking levels");
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("caps output by unified context", async () => {
		const fetchMock = mockStream(done);
		const result = await streamSimple({ ...GEMINI_4_NEON, contextWindow: 8192 }, context, {
			apiKey: key,
			reasoning: "medium",
		}).result();
		expect(result.stopReason, result.errorMessage).toBe("stop");
		const payload = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
		expect(payload.generationConfig.maxOutputTokens).toBeLessThan(4096);
	});

	it("streams signed thoughts, text, parallel tool calls, usage and replays tool results", async () => {
		mockStream(
			{ candidates: [{ content: { parts: [{ thought: true, thoughtSignature: "cGxhbg==" }] } }] },
			{ candidates: [{ content: { parts: [{ text: "Checking " }, { text: "files" }] } }] },
			{
				candidates: [
					{
						content: {
							parts: [
								{
									functionCall: { id: "call-1", name: "read", args: { path: "a.txt" } },
									thoughtSignature: "YWJjZA==",
								},
								{ functionCall: { id: "call-2", name: "read", args: { path: "b.txt" } } },
							],
						},
						finishReason: "STOP",
					},
				],
				usageMetadata: {
					promptTokenCount: 10_000,
					cachedContentTokenCount: 8_000,
					candidatesTokenCount: 100,
					thoughtsTokenCount: 200,
					totalTokenCount: 10_300,
				},
			},
		);
		const result = await streamSimple(GEMINI_4_NEON, context, { apiKey: key, reasoning: "high" }).result();
		expect(result.stopReason, result.errorMessage).toBe("toolUse");
		expect(result.content[0]).toEqual({ type: "thinking", thinking: "", thinkingSignature: "cGxhbg==" });
		const calls = result.content.filter((part) => part.type === "toolCall");
		expect(calls).toHaveLength(2);
		expect(calls[0].thoughtSignature).toBe("YWJjZA==");
		expect(calls[1].thoughtSignature).toBeUndefined();
		expect(result.usage).toMatchObject({ input: 2000, output: 300, cacheRead: 8000, reasoning: 200 });
		expect(result.usage.cost.total).toBeCloseTo(0.0117);
		const results: ToolResultMessage[] = calls.map((call, i) => ({
			role: "toolResult",
			toolCallId: call.id,
			toolName: call.name,
			content: [{ type: "text", text: `fixture ${i}` }],
			isError: false,
			timestamp: 2,
		}));
		const replay = convertMessages(GEMINI_4_NEON, { messages: [...context.messages, result, ...results] });
		expect(replay[1].parts?.[0].thoughtSignature).toBe("cGxhbg==");
		expect(replay[1].parts?.filter((part) => part.functionCall).map((part) => part.thoughtSignature)).toEqual([
			"YWJjZA==",
			undefined,
		]);
		expect(replay[2].parts?.map((part) => part.functionResponse?.response?.output)).toEqual([
			"fixture 0",
			"fixture 1",
		]);
	});

	it("does not signal toolUse for a truncated response", async () => {
		mockStream({
			candidates: [
				{ content: { parts: [{ functionCall: { name: "read", args: {} } }] }, finishReason: "MAX_TOKENS" },
			],
		});
		const result = await streamSimple(GEMINI_4_NEON, context, { apiKey: key }).result();
		expect(result.stopReason).toBe("length");
	});

	it("preserves legacy Gemini budget behavior", async () => {
		const fetchMock = mockStream(done);
		const result = await streamSimple(
			{ ...GEMINI_4_NEON, id: "gemini-2.5-pro", thinkingLevelMap: undefined },
			context,
			{
				apiKey: key,
				reasoning: "medium",
				temperature: 0.5,
			},
		).result();
		expect(result.stopReason, result.errorMessage).toBe("stop");
		const payload = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
		expect(payload.generationConfig.thinkingConfig.thinkingBudget).toBe(8192);
		expect(payload.generationConfig.temperature).toBe(0.5);
	});
});
