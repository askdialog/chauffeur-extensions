//! The Linear Map's engine: the map's own state, kept in the extension's private SQLite through
//! Core's storage broker. It never reaches Linear (Core reads it, with the user's key): it keeps
//! what the map needs between sessions, as named JSON values.
//!
//! - `pins`: the pinned projects and tasks, in the user's order.
//! - `project_agents`: the workspace of each project's agent.
//! - `display`: the mode and the tree preview of Multitasks.
//! - `cache:…`: what Linear answered last, shown while it does not answer.

use serde::Deserialize;
use serde_json::{Value, json};

pub const SCHEMA: &str = "CREATE TABLE IF NOT EXISTS entries (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);";

/// A key's longest name; keys hold letters, digits and `_ : . -`.
const MAX_KEY: usize = 200;
/// A value's largest JSON, enough for the last reading of a big project.
pub const MAX_VALUE: usize = 4 * 1024 * 1024;

/// What the engine asks of Core's storage: the extension's private SQLite.
pub trait Storage {
    fn query(&self, sql: &str, params: Vec<Value>) -> Result<Vec<Vec<Value>>, String>;
    fn batch(&self, statements: Vec<(String, Vec<Value>)>) -> Result<(), String>;
}

#[derive(Debug, PartialEq)]
pub enum Failure {
    BadRequest(String),
    Storage(String),
}

#[derive(Deserialize)]
struct Get {
    key: String,
}

#[derive(Deserialize)]
struct Set {
    key: String,
    #[serde(default)]
    value: Value,
}

fn key(name: &str) -> Result<&str, Failure> {
    let valid = !name.is_empty()
        && name.len() <= MAX_KEY
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | ':' | '.' | '-'));
    if valid {
        Ok(name)
    } else {
        Err(Failure::BadRequest(format!(
            "{name:?} is not a Linear Map key: letters, digits and _ : . - only, {MAX_KEY} at most"
        )))
    }
}

/// Answers one call of the UI (`linear_map.get`, `linear_map.set`).
pub fn call(storage: &dyn Storage, method: &str, params: Value) -> Result<Value, Failure> {
    let bad = |error: serde_json::Error| Failure::BadRequest(error.to_string());
    match method {
        "linear_map.get" => {
            let Get { key: name } = serde_json::from_value(params).map_err(bad)?;
            let rows = storage
                .query(
                    "SELECT value FROM entries WHERE key = ?1",
                    vec![json!(key(&name)?)],
                )
                .map_err(Failure::Storage)?;
            Ok(rows
                .first()
                .and_then(|row| row.first())
                .and_then(Value::as_str)
                .and_then(|text| serde_json::from_str(text).ok())
                .unwrap_or(Value::Null))
        }
        "linear_map.set" => {
            let Set { key: name, value } = serde_json::from_value(params).map_err(bad)?;
            let name = key(&name)?.to_string();
            let statement = if value.is_null() {
                (
                    "DELETE FROM entries WHERE key = ?1".to_string(),
                    vec![json!(name)],
                )
            } else {
                let text = value.to_string();
                if text.len() > MAX_VALUE {
                    return Err(Failure::BadRequest(format!(
                        "{name} is {} bytes, over the {MAX_VALUE} a value may hold",
                        text.len()
                    )));
                }
                (
                    "INSERT INTO entries (key, value, updated_at) VALUES (?1, ?2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at".to_string(),
                    vec![json!(name), json!(text)],
                )
            };
            storage.batch(vec![statement]).map_err(Failure::Storage)?;
            Ok(Value::Null)
        }
        _ => Err(Failure::BadRequest(format!(
            "{method} is not a Linear Map method"
        ))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;
    use std::sync::Mutex;

    /// The statements this engine sends, played on a map.
    #[derive(Default)]
    struct Memory(Mutex<BTreeMap<String, String>>);

    impl Storage for Memory {
        fn query(&self, _sql: &str, params: Vec<Value>) -> Result<Vec<Vec<Value>>, String> {
            let key = params[0].as_str().unwrap();
            Ok(self
                .0
                .lock()
                .unwrap()
                .get(key)
                .map(|v| vec![json!(v)])
                .into_iter()
                .collect())
        }
        fn batch(&self, statements: Vec<(String, Vec<Value>)>) -> Result<(), String> {
            let mut map = self.0.lock().unwrap();
            for (sql, params) in statements {
                let key = params[0].as_str().unwrap().to_string();
                if sql.starts_with("DELETE") {
                    map.remove(&key);
                } else {
                    map.insert(key, params[1].as_str().unwrap().to_string());
                }
            }
            Ok(())
        }
    }

    #[test]
    fn a_value_set_is_read_back_and_null_forgets_it() {
        let storage = Memory::default();
        let pins = json!([{ "kind": "project", "id": "p1", "title": "Checkout" }]);
        assert_eq!(
            call(&storage, "linear_map.get", json!({ "key": "pins" })),
            Ok(Value::Null)
        );
        call(
            &storage,
            "linear_map.set",
            json!({ "key": "pins", "value": pins }),
        )
        .unwrap();
        assert_eq!(
            call(&storage, "linear_map.get", json!({ "key": "pins" })),
            Ok(pins)
        );
        call(
            &storage,
            "linear_map.set",
            json!({ "key": "pins", "value": null }),
        )
        .unwrap();
        assert_eq!(
            call(&storage, "linear_map.get", json!({ "key": "pins" })),
            Ok(Value::Null)
        );
    }

    #[test]
    fn keys_and_methods_outside_the_map_are_refused() {
        let storage = Memory::default();
        assert!(matches!(
            call(&storage, "linear_map.get", json!({ "key": "a b" })),
            Err(Failure::BadRequest(_))
        ));
        assert!(matches!(
            call(&storage, "linear_map.get", json!({ "key": "" })),
            Err(Failure::BadRequest(_))
        ));
        assert!(matches!(
            call(&storage, "linear_map.drop", json!({})),
            Err(Failure::BadRequest(_))
        ));
        assert!(
            call(
                &storage,
                "linear_map.get",
                json!({ "key": "cache:project:8a7b-c" })
            )
            .is_ok()
        );
    }

    #[test]
    fn a_value_too_large_is_refused() {
        let storage = Memory::default();
        let big = "x".repeat(MAX_VALUE + 1);
        assert!(matches!(
            call(
                &storage,
                "linear_map.set",
                json!({ "key": "cache:projects", "value": big })
            ),
            Err(Failure::BadRequest(_))
        ));
    }
}
