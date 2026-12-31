## Inspect the queue

```ts
// Keep pending requests in submission order so a retry cannot jump ahead of an
// earlier request.
export function pending(queue: Request[]) {
    return queue.filter((request) => request.pending);
}
```

```sh
## Usage: inspect_queue WORKER
inspect_queue() {
  # Wait for the worker to flush its status before reading the number of pending
  # requests from the queue.
  wait "$1"
  queue status
}
```

## Retry a request

```ts
export function retry(request: Request) {
    // Count the attempt before sending so a timeout still counts against the
    // retry limit.
    request.attempts++;
    return send(request);
}
```

```sh
retry() {
  # Keep the original request identifier so the server can recognize a duplicate
  # delivery.
  queue submit "$1"
}
```
