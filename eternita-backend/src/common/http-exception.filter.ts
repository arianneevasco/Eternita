import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from "@nestjs/common";
import { AccessDenied } from "./access-denied";
import { AmbiguousName } from "./ambiguous-name";
import { CLIENT_MESSAGES } from "../config/error-messages.constants";
import { PolicySyntaxError } from "../policy/policy-syntax-error";
import { TamperDetected } from "../storage/types";

interface HttpResponse {
  status(code: number): { json(body: ErrorBody | AccessDeniedBody): void };
}

type AccessDeniedBody = {
  accessGranted: false;
  message: string;
};

type ErrorBody = {
  statusCode: number;
  code?: string;
  message: string;
  errors?: Record<string, string[]>;
  line?: number;
  column?: number;
  expected?: string;
};

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const response = http.getResponse<HttpResponse>();

    if (exception instanceof AccessDenied || exception instanceof TamperDetected) {
      response.status(HttpStatus.OK).json({
        accessGranted: false,
        message: CLIENT_MESSAGES.ACCESS_DENIED,
      });
      return;
    }

    if (exception instanceof AmbiguousName) {
      response.status(HttpStatus.BAD_REQUEST).json({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "AMBIGUOUS_NAME",
        message: CLIENT_MESSAGES.AMBIGUOUS_NAME_OWNER,
      });
      return;
    }

    if (exception instanceof PolicySyntaxError) {
      response.status(HttpStatus.BAD_REQUEST).json({
        statusCode: HttpStatus.BAD_REQUEST,
        message: CLIENT_MESSAGES.POLICY_SYNTAX_OWNER,
      });
      return;
    }

    const status = exception instanceof HttpException
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;
    const body = exception instanceof HttpException ? exception.getResponse() : undefined;

    response.status(status).json(this.normalize(status, body));
  }

  private normalize(status: number, body: unknown): ErrorBody {
    if (status === HttpStatus.BAD_REQUEST) {
      const payload = body && typeof body === "object" ? body as Record<string, unknown> : {};
      const rawErrors = payload.errors && typeof payload.errors === "object"
        ? payload.errors as Record<string, unknown>
        : undefined;
      const errors = rawErrors
        ? Object.fromEntries(Object.entries(rawErrors).map(([key, value]) => [
            key,
            Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [],
          ]))
        : undefined;
      const suppliedMessage = typeof payload.message === "string" ? payload.message : "";
      return {
        statusCode: status,
        code: "VALIDATION_ERROR",
        message: suppliedMessage === CLIENT_MESSAGES.INVALID_CREDENTIALS
          ? suppliedMessage
          : CLIENT_MESSAGES.INVALID_REQUEST,
        ...(errors && Object.keys(errors).length ? { errors } : {}),
      };
    }

    const responseByStatus: Record<number, Pick<ErrorBody, "code" | "message">> = {
      [HttpStatus.UNAUTHORIZED]: {
        code: "UNAUTHORIZED",
        message: CLIENT_MESSAGES.UNAUTHORIZED,
      },
      [HttpStatus.FORBIDDEN]: {
        code: "FORBIDDEN",
        message: CLIENT_MESSAGES.FORBIDDEN,
      },
      [HttpStatus.NOT_FOUND]: {
        code: "NOT_FOUND",
        message: CLIENT_MESSAGES.NOT_FOUND,
      },
      [HttpStatus.CONFLICT]: {
        code: "CONFLICT",
        message: CLIENT_MESSAGES.CONFLICT,
      },
      [HttpStatus.PAYLOAD_TOO_LARGE]: {
        code: "PAYLOAD_TOO_LARGE",
        message: CLIENT_MESSAGES.PAYLOAD_TOO_LARGE,
      },
      [HttpStatus.SERVICE_UNAVAILABLE]: {
        code: "PHOTO_STORAGE_UNAVAILABLE",
        message: CLIENT_MESSAGES.PHOTO_STORAGE_UNAVAILABLE,
      },
    };

    if (status === HttpStatus.CONFLICT && body && typeof body === "object") {
      const payload = body as Record<string, unknown>;
      if (
        (
          payload.code === "DUPLICATE_LETTER_TITLE_RECIPIENT"
          || payload.code === "ENTRY_ALREADY_PUBLISHED"
          || payload.code === "CONSTELLATION_PHOTO_REUPLOAD_REQUIRED"
        )
        && typeof payload.message === "string"
      ) {
        return { statusCode: status, code: payload.code, message: payload.message } as ErrorBody;
      }
    }

    const normalized = responseByStatus[status];
    if (normalized) return { statusCode: status, ...normalized };

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: "INTERNAL_SERVER_ERROR",
      message: CLIENT_MESSAGES.INTERNAL_ERROR,
    };
  }
}
