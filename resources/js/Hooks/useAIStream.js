import { useCallback, useRef, useState } from 'react';

function getCookie(name) {
    if (typeof document === 'undefined') return '';
    const match = document.cookie.match(new RegExp('(?:^|; )' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=([^;]*)'));
    return match ? decodeURIComponent(match[1]) : '';
}

function getCsrfHeaders() {
    const headers = {
        Accept: 'text/event-stream',
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
    };

    const xsrfCookie = getCookie('XSRF-TOKEN');
    if (xsrfCookie) {
        headers['X-XSRF-TOKEN'] = xsrfCookie;
    } else {
        const metaToken = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content');
        if (metaToken) {
            headers['X-CSRF-TOKEN'] = metaToken;
        }
    }

    return headers;
}

/**
 * Custom hook for streaming SSE responses from POST /api/v1/ai/conversations/{uuid}/messages/stream.
 * Supports progressive token deltas, AbortController cancellation, and clean error reporting.
 */
export function useAIStream() {
    const [isStreaming, setIsStreaming] = useState(false);
    const abortControllerRef = useRef(null);

    const stopStream = useCallback(() => {
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
            abortControllerRef.current = null;
        }
        setIsStreaming(false);
    }, []);

    const startStream = useCallback(async ({
        conversationUuid,
        content,
        model,
        regenerate = false,
        onMeta,
        onDelta,
        onDone,
        onError,
        onAbort,
    }) => {
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
        }

        const controller = new AbortController();
        abortControllerRef.current = controller;
        setIsStreaming(true);

        try {
            const response = await fetch(`/api/v1/ai/conversations/${conversationUuid}/messages/stream`, {
                method: 'POST',
                headers: getCsrfHeaders(),
                credentials: 'same-origin',
                signal: controller.signal,
                body: JSON.stringify({
                    ...(regenerate ? { regenerate: true } : { content }),
                    ...(model ? { model } : {}),
                }),
            });

            if (!response.ok) {
                let message = 'Unable to send message. Please try again.';
                try {
                    const errJson = await response.json();
                    if (errJson?.message) {
                        message = errJson.message;
                    }
                } catch {
                    // Ignore non-JSON error body
                }
                onError?.({ code: `http_${response.status}`, message });
                return;
            }

            if (!response.body) {
                onError?.({ code: 'no_stream', message: 'Streaming is not supported in this browser.' });
                return;
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder('utf-8');
            let buffer = '';
            let receivedTerminalEvent = false;

            const processBlock = (rawBlock) => {
                let eventType = 'message';
                const dataLines = [];

                for (const line of rawBlock.split('\n')) {
                    if (line.startsWith('event:')) {
                        eventType = line.slice(6).trim();
                    } else if (line.startsWith('data:')) {
                        dataLines.push(line.slice(5).trimStart());
                    }
                }

                if (dataLines.length === 0) return;

                let payload = null;
                try {
                    payload = JSON.parse(dataLines.join('\n'));
                } catch {
                    return;
                }

                if (eventType === 'meta') {
                    onMeta?.(payload);
                } else if (eventType === 'delta' && typeof payload?.text === 'string') {
                    onDelta?.(payload.text);
                } else if (eventType === 'done') {
                    receivedTerminalEvent = true;
                    onDone?.(payload);
                } else if (eventType === 'error') {
                    receivedTerminalEvent = true;
                    onError?.(payload);
                }
            };

            while (true) {
                const { value, done } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

                let sepIdx;
                while ((sepIdx = buffer.indexOf('\n\n')) !== -1) {
                    const block = buffer.slice(0, sepIdx);
                    buffer = buffer.slice(sepIdx + 2);
                    if (block.trim()) {
                        processBlock(block);
                    }
                }
            }

            if (buffer.trim()) {
                processBlock(buffer);
            }

            if (!receivedTerminalEvent && !controller.signal.aborted) {
                onError?.({
                    code: 'incomplete_stream',
                    message: 'The AI response stream ended unexpectedly. Please retry.',
                });
            }
        } catch (err) {
            if (err?.name === 'AbortError') {
                onAbort?.();
            } else {
                onError?.({
                    code: 'network_error',
                    message: 'Connection interrupted while receiving AI response. Please retry.',
                });
            }
        } finally {
            if (abortControllerRef.current === controller) {
                abortControllerRef.current = null;
            }
            setIsStreaming(false);
        }
    }, []);

    return {
        isStreaming,
        startStream,
        stopStream,
    };
}

export default useAIStream;
