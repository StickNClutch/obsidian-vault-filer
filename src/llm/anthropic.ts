import { requestUrl } from "obsidian";
import {
  LLMProvider,
  FilePayload,
  ClassificationResponse,
  ClassificationResult,
} from "./types";
import { buildSystemPrompt, buildUserMessage } from "./prompt";
import { VaultFilerSettings } from "../settings";

export class AnthropicProvider implements LLMProvider {
  constructor(private settings: VaultFilerSettings) {}

  async classify(
    files: FilePayload[],
    skillContent: string,
    indexContent: string
  ): Promise<ClassificationResponse> {
    const systemPrompt = buildSystemPrompt(skillContent, indexContent);
    const userMessage = buildUserMessage(files);

    const response = await requestUrl({
      url: "https://api.anthropic.com/v1/messages",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": this.settings.anthropicApiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: this.settings.anthropicModel,
        max_tokens: this.settings.maxTokens,
        system: systemPrompt,
        messages: [{ role: "user", content: userMessage }],
      }),
    });

    if (response.status === 401) {
      throw new Error("Invalid Anthropic API key. Check your settings.");
    }
    if (response.status === 429) {
      throw new Error("Rate limited by Anthropic. Try again in a moment.");
    }
    if (response.status >= 500) {
      throw new Error(`Anthropic API error (${response.status}).`);
    }
    if (response.status !== 200) {
      throw new Error(
        `Anthropic API returned status ${response.status}.`
      );
    }

    const body = response.json;
    const text: string = body.content?.[0]?.text ?? "";

    const classifications = parseClassifications(text, files);

    return {
      classifications,
      tokensUsed: body.usage
        ? { input: body.usage.input_tokens, output: body.usage.output_tokens }
        : undefined,
    };
  }

  async testConnection(): Promise<boolean> {
    try {
      const response = await requestUrl({
        url: "https://api.anthropic.com/v1/messages",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": this.settings.anthropicApiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: this.settings.anthropicModel,
          max_tokens: 10,
          messages: [{ role: "user", content: "Say hello." }],
        }),
      });
      return response.status === 200;
    } catch {
      return false;
    }
  }
}

function parseClassifications(
  text: string,
  files: FilePayload[]
): ClassificationResult[] {
  // Strip markdown fences if the LLM wrapped its response
  let cleaned = text.trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "");
  }

  try {
    const parsed = JSON.parse(cleaned);
    const results: ClassificationResult[] = parsed.classifications ?? [];

    // Validate each result has required fields
    return results.map((r) => ({
      file: String(r.file ?? ""),
      destination: String(r.destination ?? "99 Inbox/99.04 sort"),
      reasoning: String(r.reasoning ?? "No reasoning provided"),
      confidence: typeof r.confidence === "number" ? r.confidence : 0,
      action: validateAction(r.action),
      newFolderName: r.newFolderName ?? null,
    }));
  } catch {
    // If JSON parsing fails, mark all files as uncategorised
    console.error("Vault Filer: Failed to parse LLM response:", text);
    return files.map((f) => ({
      file: f.filename,
      destination: "99 Inbox/99.04 sort",
      reasoning: "LLM returned invalid JSON — could not parse classification.",
      confidence: 0,
      action: "UNCATEGORISED" as const,
      newFolderName: null,
    }));
  }
}

function validateAction(
  action: string
): "MOVE" | "CREATE_AND_MOVE" | "UNCATEGORISED" {
  if (action === "MOVE" || action === "CREATE_AND_MOVE" || action === "UNCATEGORISED") {
    return action;
  }
  return "UNCATEGORISED";
}
