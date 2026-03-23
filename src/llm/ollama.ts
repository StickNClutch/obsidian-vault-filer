import { requestUrl } from "obsidian";
import {
  LLMProvider,
  FilePayload,
  ClassificationResponse,
  ClassificationResult,
} from "./types";
import { buildSystemPrompt, buildUserMessage } from "./prompt";
import { VaultFilerSettings } from "../settings";

export class OllamaProvider implements LLMProvider {
  constructor(private settings: VaultFilerSettings) {}

  async classify(
    files: FilePayload[],
    skillContent: string,
    indexContent: string
  ): Promise<ClassificationResponse> {
    const systemPrompt = buildSystemPrompt(skillContent, indexContent);
    const userMessage = buildUserMessage(files);

    let response;
    try {
      response = await requestUrl({
        url: `${this.settings.ollamaBaseUrl}/api/chat`,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: this.settings.ollamaModel,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userMessage },
          ],
          stream: false,
          format: "json",
        }),
      });
    } catch (err) {
      throw new Error(
        `Cannot reach Ollama at ${this.settings.ollamaBaseUrl}. Is it running? (${err})`
      );
    }

    if (response.status !== 200) {
      throw new Error(`Ollama returned status ${response.status}.`);
    }

    const body = response.json;
    const text: string = body.message?.content ?? "";

    const classifications = parseClassifications(text, files);

    return {
      classifications,
      tokensUsed:
        body.prompt_eval_count != null
          ? {
              input: body.prompt_eval_count,
              output: body.eval_count ?? 0,
            }
          : undefined,
    };
  }

  async testConnection(): Promise<boolean> {
    try {
      const response = await requestUrl({
        url: `${this.settings.ollamaBaseUrl}/api/tags`,
        method: "GET",
      });
      return response.status === 200;
    } catch {
      return false;
    }
  }

  static async listModels(baseUrl: string): Promise<string[]> {
    const response = await requestUrl({
      url: `${baseUrl}/api/tags`,
      method: "GET",
    });
    return (response.json.models ?? []).map(
      (m: { name: string }) => m.name
    );
  }
}

function parseClassifications(
  text: string,
  files: FilePayload[]
): ClassificationResult[] {
  let cleaned = text.trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "");
  }

  try {
    const parsed = JSON.parse(cleaned);
    const results: ClassificationResult[] = parsed.classifications ?? [];

    return results.map((r) => ({
      file: String(r.file ?? ""),
      destination: String(r.destination ?? "99 Inbox/99.04 sort"),
      reasoning: String(r.reasoning ?? "No reasoning provided"),
      confidence: typeof r.confidence === "number" ? r.confidence : 0,
      action: validateAction(r.action),
      newFolderName: r.newFolderName ?? null,
    }));
  } catch {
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
