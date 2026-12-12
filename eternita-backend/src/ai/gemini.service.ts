import { FunctionCallingConfigMode, GoogleGenAI, type Content } from "@google/genai";
import { Injectable } from "@nestjs/common";
import { GEMINI_MODEL_ID } from "./gemini.config";
import { CLIENT_MESSAGES } from "../config/error-messages.constants";
import { AI_TOOL_DECLARATIONS, type AiToolExecution } from "./ai-tools.service";
import type { PermittedEntry } from "./access-context";
import { buildGeminiSystemInstruction } from "./gemini-prompt";
import {
  classifyGeminiError,
  extractGeminiResponse,
  GeminiServiceError,
  withTimeout,
} from "./gemini-runtime";

const GEMINI_REQUEST_TIMEOUT_MS = 45_000;

export interface GeminiAnswer {
  answer: string;
  modelName: string;
  tokenUsage?: unknown;
}

export interface GeminiToolAnswer extends GeminiAnswer {
  permittedEntries: PermittedEntry[];
  scannedCount: number;
}

export type MemorySummaryKind = "weekly" | "monthly" | "life-story";

@Injectable()
export class GeminiService {
  private ai?: GoogleGenAI;

  /** Provider used only for grounded asker Q&A. Gemini remains the default. */
  getQuestionModelName(): string {
    return process.env.AI_PROVIDER?.trim().toLowerCase() === "groq"
      ? process.env.GROQ_MODEL_ID?.trim() || "openai/gpt-oss-20b"
      : GEMINI_MODEL_ID;
  }

  private getClient(): GoogleGenAI {
    if (!process.env.GEMINI_API_KEY) {
      throw new GeminiServiceError("GEMINI_CONFIGURATION_MISSING");
    }

    this.ai ??= new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
    });

    return this.ai;
  }

  async answerQuestion(
    question: string,
    executeTool: (name: string, args: unknown) => Promise<AiToolExecution>,
    ownerPolicyText?: string,
  ): Promise<GeminiToolAnswer> {
    if (process.env.AI_PROVIDER?.trim().toLowerCase() === "groq") {
      return this.answerQuestionWithGroq(question, executeTool, ownerPolicyText);
    }
    const contents: Content[] = [{
      role: "user",
      parts: [{ text: question }],
    }];
    const permittedById = new Map<string, PermittedEntry>();
    let scannedCount = 0;
    let toolCallCount = 0;
    let requestPhase: "before_network" | "after_network" = "before_network";

    try {
      for (let turn = 0; turn < 5; turn += 1) {
        const request = this.getClient().models.generateContent({
          model: GEMINI_MODEL_ID,
          contents,
          config: {
            systemInstruction: buildGeminiSystemInstruction(ownerPolicyText),
            tools: [{ functionDeclarations: AI_TOOL_DECLARATIONS }],
            toolConfig: { functionCallingConfig: { mode: FunctionCallingConfigMode.AUTO } },
          },
        });
        requestPhase = "after_network";
        const response = await withTimeout(request, GEMINI_REQUEST_TIMEOUT_MS);
        const candidateContent = response.candidates?.[0]?.content;
        const calls = (candidateContent?.parts ?? [])
          .map((part) => part.functionCall)
          .filter((call): call is NonNullable<typeof call> => Boolean(call));

        if (calls.length === 0) {
          const extracted = extractGeminiResponse(response);
          return {
            answer: permittedById.size > 0 ? extracted.answer : CLIENT_MESSAGES.NEUTRAL_AI_DENIAL,
            tokenUsage: extracted.tokenUsage,
            modelName: GEMINI_MODEL_ID,
            permittedEntries: [...permittedById.values()],
            scannedCount,
          };
        }
        if (!candidateContent || toolCallCount + calls.length > 12) {
          throw new GeminiServiceError("GEMINI_INVALID_RESPONSE", "malformed_response");
        }

        contents.push(candidateContent);
        const functionResponses: NonNullable<Content["parts"]> = [];
        for (const call of calls) {
          toolCallCount += 1;
          const name = call.name ?? "";
          let execution: AiToolExecution | undefined;
          let output: Record<string, unknown>;
          try {
            execution = await executeTool(name, call.args ?? {});
            output = execution.output;
            scannedCount = Math.max(scannedCount, execution.scannedCount);
            for (const entry of execution.permittedEntries) permittedById.set(entry.entryId, entry);
          } catch {
            output = { error: CLIENT_MESSAGES.OPERATION_UNAVAILABLE };
          }
          functionResponses.push({
            functionResponse: {
              name: name || "unknown_tool",
              ...(call.id ? { id: call.id } : {}),
              response: { output },
            },
          });
        }
        contents.push({ role: "user", parts: functionResponses });
      }
      throw new GeminiServiceError("GEMINI_INVALID_RESPONSE", "malformed_response");
    } catch (error) {
      throw classifyGeminiError(error, { modelId: GEMINI_MODEL_ID, requestPhase });
    }
  }

  private async answerQuestionWithGroq(
    question: string,
    executeTool: (name: string, args: unknown) => Promise<AiToolExecution>,
    ownerPolicyText?: string,
  ): Promise<GeminiToolAnswer> {
    const modelName = this.getQuestionModelName();
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) throw new GeminiServiceError("GEMINI_CONFIGURATION_MISSING");

    const messages: Array<Record<string, unknown>> = [
      { role: "system", content: buildGeminiSystemInstruction(ownerPolicyText) },
      { role: "user", content: question },
    ];
    const tools = [
      { name: "search_entries", description: "Search the authenticated asker's policy-permitted published diary entries. Returns only fields permitted by the active or released frozen policy.", parameters: { type: "object", properties: { query: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 50 }, aboutAsker: { type: "boolean" } }, additionalProperties: false } },
      { name: "check_access", description: "Check the owner's Prolog policy for an entry. Returns access level without entry text.", parameters: { type: "object", properties: { entryId: { type: "string" } }, required: ["entryId"], additionalProperties: false } },
      { name: "get_entry", description: "Fetch an entry only after the server checks grant, release date, visibility, and Prolog policy.", parameters: { type: "object", properties: { entryId: { type: "string" } }, required: ["entryId"], additionalProperties: false } },
    ].map((tool) => ({ type: "function", function: tool }));

    const permittedById = new Map<string, PermittedEntry>();
    let scannedCount = 0;
    let requestPhase: "before_network" | "after_network" = "before_network";
    let toolCallCount = 0;
    try {
      for (let turn = 0; turn < 5; turn += 1) {
        requestPhase = "after_network";
        const response = await withTimeout(fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model: modelName, messages, tools, tool_choice: "auto", temperature: 0.2 }),
          signal: AbortSignal.timeout(GEMINI_REQUEST_TIMEOUT_MS),
        }), GEMINI_REQUEST_TIMEOUT_MS);
        if (!response.ok) {
          const status = response.status;
          throw new GeminiServiceError(status === 429 ? "GEMINI_RATE_LIMITED" : "GEMINI_PROVIDER_ERROR", status === 429 ? "quota_exceeded" : status === 401 ? "invalid_authentication" : status === 403 ? "permission_denied" : "unknown_provider_error");
        }
        const payload = await response.json() as {
          choices?: Array<{ message?: { content?: unknown; tool_calls?: Array<{ id: string; function?: { name?: string; arguments?: string } }> } }>;
          usage?: unknown;
        };
        const message = payload.choices?.[0]?.message;
        if (!message) throw new GeminiServiceError("GEMINI_INVALID_RESPONSE", "malformed_response");
        const calls = message.tool_calls ?? [];
        if (calls.length === 0) {
          const answer = typeof message.content === "string" ? message.content.trim() : "";
          if (!answer) throw new GeminiServiceError("GEMINI_INVALID_RESPONSE", "malformed_response");
          return { answer: permittedById.size ? answer : CLIENT_MESSAGES.NEUTRAL_AI_DENIAL, modelName, tokenUsage: payload.usage, permittedEntries: [...permittedById.values()], scannedCount };
        }
        if (toolCallCount + calls.length > 12) throw new GeminiServiceError("GEMINI_INVALID_RESPONSE", "malformed_response");
        messages.push({ role: "assistant", content: message.content ?? null, tool_calls: calls });
        for (const call of calls) {
          toolCallCount += 1;
          const name = call.function?.name ?? "";
          let output: Record<string, unknown>;
          try {
            const args = JSON.parse(call.function?.arguments ?? "{}");
            const execution = await executeTool(name, args);
            output = execution.output;
            scannedCount = Math.max(scannedCount, execution.scannedCount);
            for (const entry of execution.permittedEntries) permittedById.set(entry.entryId, entry);
          } catch {
            output = { error: CLIENT_MESSAGES.OPERATION_UNAVAILABLE };
          }
          messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(output) });
        }
      }
      throw new GeminiServiceError("GEMINI_INVALID_RESPONSE", "malformed_response");
    } catch (error) {
      if (error instanceof GeminiServiceError) throw error;
      throw classifyGeminiError(error, { modelId: modelName, requestPhase });
    }
  }

  async summarizeEntries(
    kind: MemorySummaryKind,
    permittedEntries: PermittedEntry[],
  ): Promise<GeminiAnswer> {
    const entries = permittedEntries
      .filter((entry) => entry.accessLevel === "full")
      .map((entry) => `${entry.citation}\nDate: ${entry.entryDate ?? "date unavailable"}\nTitle: ${entry.title ?? "Untitled"}\nMood rating: ${entry.moodRating ?? "not recorded"}\nEntry: ${entry.content ?? ""}`)
      .join("\n\n");
    const purpose = kind === "weekly"
      ? "Summarize the events and recorded mood ratings for this week. Refer to numeric values only as mood ratings; do not infer or name emotions from them."
      : kind === "monthly"
        ? "Summarize important memories for this month, emphasizing the selected favorites and representing their dates accurately."
        : "Write a concise life-story summary from the selected favorite entries, preserving their chronology and not inventing facts.";
    const prompt = [
      "You are Eternita's grounded memory summarizer.",
      purpose,
      "Use only facts stated in the provided entries. Do not infer missing events or feelings.",
      "Cite every factual memory with its exact supplied entry citation and date.",
      "Never mention records that are not in the supplied context.",
      "<permitted_entries>",
      entries,
      "</permitted_entries>",
    ].join("\n\n");

    return this.generate(prompt);
  }

  async transcribeAudio(audio: Buffer, mimeType: string): Promise<string> {
    let requestPhase: "before_network" | "after_network" = "before_network";
    try {
      const request = this.getClient().models.generateContent({
        model: GEMINI_MODEL_ID,
        contents: [{
          role: "user",
          parts: [
            {
              text: 'Transcribe this audio verbatim. Reply only as JSON: {"transcript": string, "language": string}. Use an empty transcript if there is no speech.',
            },
            { inlineData: { mimeType, data: audio.toString("base64") } },
          ],
        }],
        config: { responseMimeType: "application/json" },
      });
      requestPhase = "after_network";
      const response = await withTimeout(request, 30_000);
      return extractGeminiResponse(response).answer;
    } catch (error) {
      throw classifyGeminiError(error, { modelId: GEMINI_MODEL_ID, requestPhase });
    }
  }

  private async generate(prompt: string): Promise<GeminiAnswer> {

    let requestPhase: "before_network" | "after_network" = "before_network";
    try {
      const request = this.getClient().models.generateContent({
        model: GEMINI_MODEL_ID,
        contents: prompt,
      });
      requestPhase = "after_network";
      const response = await withTimeout(
        request,
        15_000,
      );
      const extracted = extractGeminiResponse(response);

      return {
        answer: extracted.answer,
        modelName: GEMINI_MODEL_ID,
        tokenUsage: extracted.tokenUsage,
      };
    } catch (error) {
      throw classifyGeminiError(error, {
        modelId: GEMINI_MODEL_ID,
        requestPhase,
      });
    }
  }
}
