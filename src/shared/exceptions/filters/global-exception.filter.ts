import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { DomainException } from '../base/domain.exception';
import { ErrorResponseDto } from '../dto/error-response.dto';

const DOMAIN_CODE_TO_HTTP: Record<string, HttpStatus> = {
  NOT_FOUND: HttpStatus.NOT_FOUND,
  USER_NOT_FOUND: HttpStatus.NOT_FOUND,
  ROLE_NOT_FOUND: HttpStatus.NOT_FOUND,
  CONFLICT: HttpStatus.CONFLICT,
  CERTIFICATE_NOT_AVAILABLE: HttpStatus.CONFLICT,
  EMAIL_CONFLICT: HttpStatus.CONFLICT,
  USER_ALREADY_DISABLED: HttpStatus.CONFLICT,
  USER_ALREADY_ACTIVE: HttpStatus.CONFLICT,
  USER_ALREADY_DELETED: HttpStatus.CONFLICT,
  LAST_AUDITOR: HttpStatus.CONFLICT,
  VALIDATION_ERROR: HttpStatus.UNPROCESSABLE_ENTITY,
  INVALID_CREDENTIALS: HttpStatus.UNAUTHORIZED,
  RECOVERY_CODE_INVALID: HttpStatus.BAD_REQUEST,
  RECOVERY_CODE_EXPIRED: HttpStatus.GONE,
  RECOVERY_CODE_ALREADY_USED: HttpStatus.CONFLICT,
  INVALID_TOKEN: HttpStatus.UNAUTHORIZED,
  USER_SELF_DISABLE: HttpStatus.FORBIDDEN,
  USER_SELF_DELETE: HttpStatus.FORBIDDEN,
  BAD_REQUEST: HttpStatus.BAD_REQUEST,
  UNAUTHORIZED: HttpStatus.UNAUTHORIZED,
  FORBIDDEN: HttpStatus.FORBIDDEN,
  GONE: HttpStatus.GONE,
  TOO_MANY_REQUESTS: HttpStatus.TOO_MANY_REQUESTS,
  EMAIL_DELIVERY_ERROR: HttpStatus.INTERNAL_SERVER_ERROR,
  ELECTOR_CONFLICT: HttpStatus.CONFLICT,
  ELECTOR_NOT_FOUND: HttpStatus.NOT_FOUND,
  CANDIDATE_CONFLICT: HttpStatus.CONFLICT,
  CANDIDATE_ALREADY_ACTIVE: HttpStatus.CONFLICT,
  CANDIDATE_COMPANION_INCOMPLETE: HttpStatus.BAD_REQUEST,
  CANDIDATE_NOT_FOUND: HttpStatus.NOT_FOUND,
  ELECTOR_ALREADY_INACTIVE: HttpStatus.CONFLICT,
  ELECTION_NAME_CONFLICT: HttpStatus.CONFLICT,
  ELECTION_CODE_EXHAUSTED: HttpStatus.CONFLICT,
  ELECTION_CODE_CONFLICT: HttpStatus.CONFLICT,
  ELECTION_NOT_FOUND: HttpStatus.NOT_FOUND,
  ELECTION_NOT_PUBLISHED: HttpStatus.CONFLICT,
  ELECTION_REPORT_NOT_AVAILABLE: HttpStatus.CONFLICT,
  RESULTS_SYNC_INCONSISTENT: HttpStatus.CONFLICT,
  ELECTION_NOT_EDITABLE: HttpStatus.CONFLICT,
  ELECTION_NOT_DELETABLE: HttpStatus.CONFLICT,
  ELECTION_NOT_REGISTERABLE: HttpStatus.CONFLICT,
  ELECTION_NOT_MODIFIABLE: HttpStatus.CONFLICT,
  ELECTORAL_ROLL_NOT_FOUND: HttpStatus.NOT_FOUND,
  ELECTION_STATUS_TRANSITION_INVALID: HttpStatus.CONFLICT,
  ELECTION_NOT_WITHIN_SCHEDULE: HttpStatus.UNPROCESSABLE_ENTITY,
  ELECTION_NOT_ENDED: HttpStatus.UNPROCESSABLE_ENTITY,
  ELECTION_MISSING_ELECTORAL_ROLL: HttpStatus.CONFLICT,
  ELECTION_NO_CANDIDATES: HttpStatus.CONFLICT,
  ELECTION_START_REQUIRES_USER: HttpStatus.UNPROCESSABLE_ENTITY,
  ELECTION_HAS_CANDIDATES: HttpStatus.CONFLICT,
  ELECTION_HAS_VOTES: HttpStatus.CONFLICT,
  ELECTION_INVALID_DATE_RANGE: HttpStatus.BAD_REQUEST,
  ELECTION_INVALID_DATE: HttpStatus.BAD_REQUEST,
  ELECTION_INVALID_TIME: HttpStatus.BAD_REQUEST,
  AUDIT_LOG_INVALID_DATE: HttpStatus.BAD_REQUEST,
  AUDIT_LOG_INVALID_DATE_RANGE: HttpStatus.BAD_REQUEST,
  CANDIDACY_DUPLICATE: HttpStatus.CONFLICT,
  CANDIDACY_NOT_FOUND: HttpStatus.NOT_FOUND,
  ELECTION_NOT_ELIGIBLE_FOR_CANDIDACY: HttpStatus.CONFLICT,
  ELECTION_NO_VALID_CANDIDATES: HttpStatus.CONFLICT,
  ELECTION_NOT_ACTIVE: HttpStatus.CONFLICT,
  BLANK_VOTE_DISABLED: HttpStatus.CONFLICT,
  BLANK_VOTE_CANDIDACY_MANAGED: HttpStatus.CONFLICT,
  BLANK_VOTE_CANDIDATE_NOT_FOUND: HttpStatus.INTERNAL_SERVER_ERROR,
  BALLOT_CREDENTIAL_ALREADY_ISSUED: HttpStatus.CONFLICT,
  COMMITMENT_ALREADY_REGISTERED: HttpStatus.CONFLICT,
  BALLOT_ALREADY_USED: HttpStatus.CONFLICT,
  BALLOT_RECEIPT_NOT_FOUND: HttpStatus.NOT_FOUND,
  RESULTS_NOT_AVAILABLE: HttpStatus.CONFLICT,
  RESULTS_NOT_PUBLISHED: HttpStatus.CONFLICT,
  NOT_ELIGIBLE: HttpStatus.FORBIDDEN,
  INVALID_PROOF: HttpStatus.UNPROCESSABLE_ENTITY,
  INVALID_SIGNATURE: HttpStatus.UNPROCESSABLE_ENTITY,
  INVALID_BLINDED_MESSAGE: HttpStatus.UNPROCESSABLE_ENTITY,
  VOTE_ALREADY_REGISTERED: HttpStatus.CONFLICT,
  IDEMPOTENCY_KEY_CONFLICT: HttpStatus.CONFLICT,
  INTERNAL_SERVER_ERROR: HttpStatus.INTERNAL_SERVER_ERROR,
};

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const errorResponse = this.buildErrorResponse(exception, request.url);

    const { statusCode } = errorResponse;

    const message = Array.isArray(errorResponse.message)
      ? errorResponse.message.join(', ')
      : errorResponse.message;

    if (statusCode >= 500) {
      this.logger.error(exception);
    } else {
      // Log the route template, never the concrete URL: the receipt route carries a ballotId in its
      // path, and ballot identifiers must not reach application logs.
      const routeInfo: { path?: unknown } | undefined = (request as { route?: { path?: unknown } })
        .route;
      const loggedPath =
        typeof routeInfo?.path === 'string'
          ? `${request.baseUrl ?? ''}${routeInfo.path}`
          : request.path;
      this.logger.warn(`${request.method} ${loggedPath} -> ${statusCode} ${message}`);
    }

    response.status(statusCode).json(errorResponse);
  }

  private buildErrorResponse(exception: unknown, path: string): ErrorResponseDto {
    const timestamp = new Date().toISOString();

    if (exception instanceof DomainException) {
      const statusCode = DOMAIN_CODE_TO_HTTP[exception.code] ?? HttpStatus.INTERNAL_SERVER_ERROR;

      return new ErrorResponseDto({
        statusCode,
        error: exception.code,
        message: exception.message,
        timestamp,
        path,
      });
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const exceptionResponse = exception.getResponse();

      const message =
        typeof exceptionResponse === 'object' && 'message' in exceptionResponse
          ? exceptionResponse.message
          : exception.message;

      return new ErrorResponseDto({
        statusCode: status,
        error: exception.name.replace('Exception', ''),
        message:
          typeof message === 'string'
            ? message
            : Array.isArray(message)
              ? message
              : String(message),
        timestamp,
        path,
      });
    }

    this.logger.fatal('Unhandled exception', exception);
    return new ErrorResponseDto({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      error: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred. Please try again later.',
      timestamp,
      path,
    });
  }
}
