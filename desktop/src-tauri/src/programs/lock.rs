use super::fields::ProgramError;

/// Same list as `project_field_policy.ALWAYS_EDITABLE_FIELDS`.
/// `affiliate_profile_id` is not included: the desktop inventory drops portal login fields.
pub const ALWAYS_EDITABLE: &[&str] = &[
    "affiliate_contact_email",
    "support_email",
    "payout_schedule",
    "min_payout",
    "payout_methods",
    "commission_hold_days",
    "payout_delay_days",
    "payout_day_of_month",
    "payout_weekday",
    "ship_to_countries",
    "ship_to_worldwide",
    "ship_excluded_countries",
    "regional_stores",
    "signup_options",
];

pub fn fields_locked(status: &str, has_campaign: bool) -> bool {
    status == "CAMPAIGNING" || status == "RETIRED" || has_campaign
}

pub fn manual_rejected(locked: bool, names: &[String]) -> Result<(), ProgramError> {
    if !locked {
        return Ok(());
    }
    for name in names {
        if !ALWAYS_EDITABLE.contains(&name.as_str()) {
            return Err(ProgramError::Locked(name.clone()));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lock_blocks_ordinary_fields_and_keeps_the_always_editable_set() {
        assert!(!fields_locked("APPROVED", false));
        assert!(fields_locked("APPROVED", true));
        assert!(fields_locked("CAMPAIGNING", false));
        assert!(fields_locked("RETIRED", false));
        assert!(fields_locked("DRAFT", true));
        let email = vec!["support_email".to_string()];
        assert!(manual_rejected(true, &email).is_ok());
        let name = vec!["project_name".to_string()];
        assert!(matches!(
            manual_rejected(true, &name),
            Err(ProgramError::Locked(_))
        ));
        assert!(manual_rejected(false, &name).is_ok());
        assert!(!ALWAYS_EDITABLE.contains(&"domain"));
        assert!(!ALWAYS_EDITABLE.contains(&"affiliate_profile_id"));
    }
}
