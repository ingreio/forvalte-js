# @ingreio/forvalte

Zero-dependency TypeScript client for the Forvalte billing API: offline license verification, webhook verification and a thin API client.

## Install from npm

```sh
npm install @ingreio/forvalte
```

## Identify a customer

```ts
await client.identify({ id: userId, name: "Ada", email: "ada@example.com" }); // PUT /v1/customers/{id} -> { id }
```

Call it at signup or login, or to backfill. Omitted fields are kept and `""` clears. It never grants access; ownership comes from the key and user token, not the email.
