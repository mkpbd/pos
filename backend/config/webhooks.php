<?php

return [

    /*
    |--------------------------------------------------------------------------
    | WH1: outbound webhooks
    |--------------------------------------------------------------------------
    | Endpoint addresses are set by the shop: https only and public hosts only (the Shared
    | outbound host guard). Private hosts / plain http are for local development and tests.
    | A failed delivery is retried after 1 min, 5 min, 30 min, 2 h and 6 h (6 tries in all).
    */
    'allow_private_hosts' => (bool) env('WEBHOOKS_ALLOW_PRIVATE_HOSTS', false),
    'allow_insecure_http' => (bool) env('WEBHOOKS_ALLOW_INSECURE_HTTP', false),
    'timeout' => (int) env('WEBHOOKS_TIMEOUT', 10),
    'connect_timeout' => (int) env('WEBHOOKS_CONNECT_TIMEOUT', 5),
    'backoff' => [60, 300, 1800, 7200, 21600],
    'max_endpoints' => 20,
];
