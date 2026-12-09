// Where: crates/vfs_cli_app/src/lib.rs
// What: Agent-facing CLI library for canister-backed wiki operations.
// Why: The CLI talks to the canister using node-oriented APIs.
pub mod claude;
pub mod cli;
pub mod codex;
pub mod commands;
#[cfg(test)]
mod commands_fs_tests;
#[cfg(test)]
mod commands_maintenance_tests;
pub mod context_pack;
pub mod conversation_wiki;
pub mod github_ingest;
pub mod github_source;
pub mod hermes;
pub mod identity;
pub mod identity_mode;
mod local_fs;
pub mod maintenance;
mod plugin_payload;
mod purge_source_capture;
pub mod skill_registry;
#[cfg(test)]
mod skill_registry_tests;

pub mod learning;
pub mod learning_evaluation;
pub mod learning_runner;

pub mod agent_config;
pub mod agent_doctor;
pub mod agent_setup;

pub mod agent_status;

pub mod identity_policy;
pub mod vault_env;
