use chauffeur_extension_api::{Failure, Host, Init, Runtime};
use chauffeur_extension_linear_map::{SCHEMA, Storage, call};
use serde_json::{Value, json};
use std::future::Future;
use std::pin::Pin;

/// Core's storage broker, the extension's private SQLite.
struct Broker(Host);

impl Storage for Broker {
    fn query(&self, sql: &str, params: Vec<Value>) -> Result<Vec<Vec<Value>>, String> {
        self.0
            .call("storage.query", json!({ "sql": sql, "params": params }))
            .map_err(|failure| failure.message)
    }

    fn batch(&self, statements: Vec<(String, Vec<Value>)>) -> Result<(), String> {
        let statements: Vec<Value> = statements
            .into_iter()
            .map(|(sql, params)| json!({ "sql": sql, "params": params }))
            .collect();
        self.0
            .call::<()>("storage.batch", statements)
            .map_err(|failure| failure.message)
    }
}

struct LinearMapRuntime {
    host: Host,
}

impl Runtime for LinearMapRuntime {
    fn call(
        &self,
        method: String,
        params: Value,
    ) -> Pin<Box<dyn Future<Output = Result<Value, Failure>> + Send + '_>> {
        let host = self.host.clone();
        Box::pin(async move {
            // Core's storage answers on the host connection: wait for it off the async threads.
            tokio::task::spawn_blocking(move || call(&Broker(host), &method, params))
                .await
                .map_err(Failure::internal)?
                .map_err(|failure| match failure {
                    chauffeur_extension_linear_map::Failure::BadRequest(message) => {
                        Failure {
                            code: 400, // Core's BAD_REQUEST: the UI says it as a refusal.
                            message,
                            data: None,
                        }
                    }
                    chauffeur_extension_linear_map::Failure::Storage(message) => {
                        Failure::unavailable(format!("The Linear Map's storage: {message}"))
                    }
                })
        })
    }
}

fn initialize(host: Host, init: &Init) -> Result<LinearMapRuntime, Failure> {
    if init.extension != "linear_map" || init.version != env!("CARGO_PKG_VERSION") {
        return Err(Failure::unavailable(
            "This Linear Map executable does not match its package manifest; reinstall the extension",
        ));
    }
    host.call::<()>("storage.bootstrap", json!({ "schema": SCHEMA }))?;
    Ok(LinearMapRuntime { host })
}

#[tokio::main(flavor = "multi_thread", worker_threads = 2)]
async fn main() -> std::io::Result<()> {
    chauffeur_extension_api::run(initialize).await
}
