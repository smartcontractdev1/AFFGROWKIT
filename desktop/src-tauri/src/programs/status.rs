use super::fields::ProgramError;

pub const STATUSES: [&str; 9] = [
    "DRAFT",
    "PASSED",
    "FAILED",
    "READY",
    "APPLIED",
    "APPROVED",
    "CAMPAIGNING",
    "RETIRED",
    "REJECTED",
];

/// Whitelist from `program_transitions.py`. CAMPAIGNING and RETIRED are in the
/// table because campaigns infer them. `manual_transition` still refuses those targets.
pub fn allowed(from: &str, to: &str) -> bool {
    matches!(
        (from, to),
        ("DRAFT", "PASSED")
            | ("DRAFT", "FAILED")
            | ("PASSED", "READY")
            | ("PASSED", "REJECTED")
            | ("FAILED", "DRAFT")
            | ("READY", "APPLIED")
            | ("READY", "PASSED")
            | ("READY", "REJECTED")
            | ("APPLIED", "APPROVED")
            | ("APPLIED", "READY")
            | ("APPLIED", "REJECTED")
            | ("APPROVED", "CAMPAIGNING")
            | ("APPROVED", "APPLIED")
            | ("APPROVED", "REJECTED")
            | ("CAMPAIGNING", "RETIRED")
            | ("RETIRED", "APPROVED")
            | ("RETIRED", "CAMPAIGNING")
            | ("REJECTED", "DRAFT")
            | ("REJECTED", "PASSED")
            | ("REJECTED", "READY")
            | ("REJECTED", "APPLIED")
            | ("REJECTED", "APPROVED")
    )
}

pub fn next_manual(from: &str) -> Vec<&'static str> {
    STATUSES
        .into_iter()
        .filter(|to| manual_transition(from, to).is_ok())
        .collect()
}

pub fn manual_transition(from: &str, to: &str) -> Result<(), ProgramError> {
    if !STATUSES.contains(&from) || !STATUSES.contains(&to) || !allowed(from, to) {
        return Err(ProgramError::Transition);
    }
    if to == "CAMPAIGNING" || to == "RETIRED" {
        return Err(ProgramError::Transition);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_status_pair_matches_the_whitelist_and_blocks_hand_picked_operations() {
        for from in STATUSES {
            for to in STATUSES {
                let listed = allowed(from, to);
                let manual = manual_transition(from, to);
                if to == "CAMPAIGNING" || to == "RETIRED" || !listed {
                    assert!(manual.is_err(), "{from} → {to} must be blocked");
                } else {
                    assert!(manual.is_ok(), "{from} → {to} must be allowed");
                }
            }
        }
        assert!(allowed("APPROVED", "CAMPAIGNING"));
        assert!(allowed("CAMPAIGNING", "RETIRED"));
        assert!(allowed("RETIRED", "CAMPAIGNING"));
        assert!(!allowed("DRAFT", "APPROVED"));
        assert!(!allowed("DRAFT", "DRAFT"));
    }
}
