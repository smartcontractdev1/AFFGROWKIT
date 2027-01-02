//! Program rules. No database and no filesystem.
//! Status whitelist matches AFFILIATE GLOBAL `vps/domain/program_transitions.py`.
//! Operational inference matches `vps/lifecycle/domain/project_policy.py`.

mod fields;
mod host;
mod lock;
mod policy;
mod status;

pub use fields::{normalize_patch, require_reject, ProgramError};
pub use host::program_domain;
pub use lock::{fields_locked, manual_rejected, ALWAYS_EDITABLE};
pub use policy::{fact_from_ads_status, infer_status};
pub use status::{manual_transition, next_manual, STATUSES};
