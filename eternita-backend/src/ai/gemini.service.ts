import { FunctionCallingConfigMode, GoogleGenAI, type Content } from "@google/genai";
import { Injectable } from "@nestjs/common";
import { GEMINI_MODEL_ID } from "./gemini.config";
import { CLIENT_MESSAGES } from "../config/error-messages.constants";
import { AI_TOOL_DECLARATIONS, type AiToolExecution } from "./ai-tools.service";
import type { PermittedEntry } from "./access-context";
import {
  classifyGeminiError,
  extractGeminiResponse,
  GeminiServiceError,
  withTimeout,
} from "./gemini-runtime";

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
  ): Promise<GeminiToolAnswer> {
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
            systemInstruction: [
              "You answer questions about a private diary.",
              "You have no direct access to the vault. Use only the provided tools to search, check access, or fetch entries.",
              "Call search_entries before answering questions about diary records. Use get_entry only for IDs returned by search_entries or check_access.",
              "Never claim diary facts unless returned by an authorized tool. Respect the returned accessLevel and cite factual claims using the exact citation returned by a tool.",
              "If tools return no permitted records, say you cannot answer from available records.",
            ].join(" "),
            tools: [{ functionDeclarations: AI_TOOL_DECLARATIONS }],
            toolConfig: { functionCallingConfig: { mode: FunctionCallingConfigMode.AUTO } },
          },
        });
        requestPhase = "after_network";
        const response = await withTimeout(request, 15_000);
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
