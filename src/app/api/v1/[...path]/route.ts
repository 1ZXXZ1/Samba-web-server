import { NextRequest, NextResponse } from 'next/server';

/**
 * Catch-all API proxy route — proxies all /api/v1/* requests to the Samba AD DC Management API backend.
 *
 * This solves the issue where the frontend defaults to baseURL="/api/v1" but the Next.js server
 * has no matching routes. All requests are now forwarded to the Python/FastAPI backend.
 *
 * Configuration:
 *   SAMBA_API_URL — full base URL of the backend (default: http://localhost:8080/api/v1)
 *
 * Example:
 *   GET  /api/v1/auth/me        → http://localhost:8080/api/v1/auth/me
 *   POST /api/v1/auth/login     → http://localhost:8080/api/v1/auth/login
 *   GET  /api/v1/users/list     → http://localhost:8080/api/v1/users/list
 */

const BACKEND_URL = process.env.SAMBA_API_URL || 'http://localhost:8080/api/v1';

// Maximum request body size (10 MB)
const MAX_BODY_SIZE = 10 * 1024 * 1024;

async function proxyRequest(request: NextRequest, method: string) {
  try {
    // Build the target URL from the catch-all path segments
    const pathSegments = request.nextUrl.pathname
      .replace(/^\/api\/v1\/?/, '')  // strip /api/v1/ prefix
      .split('/')
      .filter(Boolean);

    const targetUrl = `${BACKEND_URL}/${pathSegments.join('/')}`;

    // Preserve query parameters
    const searchParams = request.nextUrl.searchParams.toString();
    const fullUrl = searchParams ? `${targetUrl}?${searchParams}` : targetUrl;

    // Build headers — forward auth headers and content type
    const headers: Record<string, string> = {};

    // Forward Authorization header (Bearer token)
    const authHeader = request.headers.get('authorization');
    if (authHeader) {
      headers['Authorization'] = authHeader;
    }

    // Forward X-API-Key header
    const apiKeyHeader = request.headers.get('x-api-key');
    if (apiKeyHeader) {
      headers['X-API-Key'] = apiKeyHeader;
    }

    // Forward Content-Type if present
    const contentType = request.headers.get('content-type');
    if (contentType) {
      headers['Content-Type'] = contentType;
    }

    // Forward Accept header
    const acceptHeader = request.headers.get('accept');
    if (acceptHeader) {
      headers['Accept'] = acceptHeader;
    }

    // Build fetch options
    const fetchOptions: RequestInit = {
      method,
      headers,
      redirect: 'follow',
    };

    // Attach body for methods that support it
    if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
      const body = await request.arrayBuffer();
      if (body.byteLength > 0 && body.byteLength <= MAX_BODY_SIZE) {
        fetchOptions.body = body;
      }
    }

    // Make the proxied request
    const backendResponse = await fetch(fullUrl, fetchOptions);

    // Build the response, preserving status and headers
    const responseHeaders = new Headers();

    // Forward relevant response headers
    const contentTypeResponse = backendResponse.headers.get('content-type');
    if (contentTypeResponse) {
      responseHeaders.set('Content-Type', contentTypeResponse);
    }

    const responseBody = await backendResponse.arrayBuffer();

    return new NextResponse(responseBody, {
      status: backendResponse.status,
      statusText: backendResponse.statusText,
      headers: responseHeaders,
    });

  } catch (error: unknown) {
    console.error('[API Proxy] Error:', error);

    const message = error instanceof Error ? error.message : 'Unknown proxy error';

    // Check if it's a connection error
    if (message.includes('ECONNREFUSED') || message.includes('fetch failed')) {
      return NextResponse.json(
        {
          status: 'error',
          detail: `Cannot connect to Samba AD API backend at ${BACKEND_URL}. Ensure the backend is running and SAMBA_API_URL is configured correctly.`,
          error_code: 'BACKEND_UNREACHABLE',
        },
        { status: 502 }
      );
    }

    return NextResponse.json(
      {
        status: 'error',
        detail: `API proxy error: ${message}`,
        error_code: 'PROXY_ERROR',
      },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  return proxyRequest(request, 'GET');
}

export async function POST(request: NextRequest) {
  return proxyRequest(request, 'POST');
}

export async function PUT(request: NextRequest) {
  return proxyRequest(request, 'PUT');
}

export async function PATCH(request: NextRequest) {
  return proxyRequest(request, 'PATCH');
}

export async function DELETE(request: NextRequest) {
  return proxyRequest(request, 'DELETE');
}
