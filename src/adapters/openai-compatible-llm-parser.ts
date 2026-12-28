import {
  parseLlmParserOutput,
  type LlmParserOutput,
  type OrderParserPort,
} from "../domain/parser-contract";

export function createOpenAICompatibleLlmParser(input: {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  fetchImpl?: typeof fetch;
}): OrderParserPort {
  const baseUrl = (input.baseUrl ?? "https://api.openai.com/v1").replace(/\/$/, "");
  const model = input.model ?? "gpt-4o-mini";
  const fetchImpl = input.fetchImpl ?? fetch;

  return {
    async parse(text: string): Promise<LlmParserOutput> {
      const response = await fetchImpl(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${input.apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model,
          temperature: 0,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                "Extract order JSON only. Return buyerName, items[{name, qty, unit, unitPriceIdr}], notes. Use null for unknown fields. Never compute totals.",
            },
            { role: "user", content: text },
          ],
        }),
      });

      if (!response.ok) {
        throw new Error(`LLM parser request failed with status ${response.status}`);
      }

      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = payload.choices?.[0]?.message?.content;
      if (content === undefined) {
        throw new Error("LLM parser returned empty content");
      }
      return parseLlmParserOutput(JSON.parse(content) as unknown);
    },
  };
}
