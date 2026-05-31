import { NextRequest, NextResponse } from 'next/server';

/**
 * Catch-all API proxy route — proxies all /api/v1/* requests to the Samba AD DC Management API backend.
 *
 * Configuration:
 *   SAMBA_API_URL — full base URL of the backend (default: http://127.0.0.1:8099/api/v1)
 */

const BACKEND_URL = process.env.SAMBA_API_URL || 'http://127.0.0.1:8099/api/v1';
const MAX_BODY_SIZE = 10 * 1024 * 1024;

async function proxyRequest(request: NextRequest, method: string) {
  try {
    // Build the target URL from the catch-all path segments
    const pathSegments = request.nextUrl.pathname
      .replace(/^\/api\/v1\/?/, '')
      .split('/')
      .filter(Boolean);

    const targetUrl = `${BACKEND_URL}/${pathSegments.join('/')}`;

    // Preserve query parameters
    const searchParams = request.nextUrl.searchParams.toString();
    const fullUrl = searchParams ? `${targetUrl}?${searchParams}` : targetUrl;

    // Build headers — forward auth headers and content type
    const headers: Record<string, string> = {};

    const authHeader = request.headers.get('authorization');
    if (authHeader) headers['Authorization'] = authHeader;

    const apiKeyHeader = request.headers.get('x-api-key');
    if (apiKeyHeader) headers['X-API-Key'] = apiKeyHeader;

    const contentType = request.headers.get('content-type');
    if (contentType) headers['Content-Type'] = contentType;

    const acceptHeader = request.headers.get('accept');
    if (acceptHeader) headers['Accept'] = acceptHeader;

    const fetchOptions: RequestInit = {
      method,
      headers,
      redirect: 'follow',
    };

    if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
      const body = await request.arrayBuffer();
      if (body.byteLength > 0 && body.byteLength <= MAX_BODY_SIZE) {
        fetchOptions.body = body;
      }
    }

    const backendResponse = await fetch(fullUrl, fetchOptions);

    const responseHeaders = new Headers();
    const contentTypeResponse = backendResponse.headers.get('content-type');
    if (contentTypeResponse) {
      responseHeaders.set('Content-Type', contentTypeResponse);
    }

    responseHeaders.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    responseHeaders.set('Pragma', 'no-cache');
    responseHeaders.set('Expires', '0');

    const responseBody = await backendResponse.arrayBuffer();

    return new NextResponse(responseBody, {
      status: backendResponse.status,
      statusText: backendResponse.statusText,
      headers: responseHeaders,
    });

  } catch (error: unknown) {
    console.error('[API Proxy] Error:', error);
    const message = error instanceof Error ? error.message : 'Unknown proxy error';

    if (message.includes('ECONNREFUSED') || message.includes('fetch failed')) {
      return NextResponse.json(
        {
          status: 'error',
          detail: `Cannot connect to Samba AD API backend at ${BACKEND_URL}. Ensure the backend is running on port 8099.`,
          error_code: 'BACKEND_UNREACHABLE',
        },
        { status: 502 }
      );
    }

    return NextResponse.json(
      { status: 'error', detail: `API proxy error: ${message}`, error_code: 'PROXY_ERROR' },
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
