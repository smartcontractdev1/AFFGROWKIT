pub struct Decision {
    pub to_status: Option<&'static str>,
    #[allow(dead_code)]
    pub reason: String,
    #[allow(dead_code)]
    pub needs_review: bool,
}

fn none() -> Decision {
    Decision {
        to_status: None,
        reason: String::new(),
        needs_review: false,
    }
}

pub fn is_open(status: &str) -> bool {
    matches!(
        status,
        "TESTING" | "AWAITING_ORDERS" | "PENDING_PAYOUT" | "WINNER"
    )
}

pub fn ended_by_loss(status: &str, stop_reason: Option<&str>) -> bool {
    status == "TEST_FAILED"
        || (status == "STOPPED"
            && matches!(
                stop_reason,
                Some("UNPROFITABLE" | "NO_ORDERS" | "MERCHANT_NOT_PAID")
            ))
}

/// Desktop campaigns store a Google Ads status, not the six lifecycle statuses.
/// ENABLED is an open test. Every other Ads status is a stopped campaign that
/// did not end as a loss, so rule 4 can ask for review instead of retiring it.
pub fn fact_from_ads_status(status: &str) -> (&'static str, Option<&'static str>) {
    if status == "ENABLED" {
        ("TESTING", None)
    } else {
        ("STOPPED", None)
    }
}

/// Copy of `decide_project_status`. The first matching rule wins.
pub fn decide_project_status(
    project_status: &str,
    campaigns: &[(&str, Option<&str>)],
    reopen: bool,
    blocked_reason: Option<&str>,
) -> Decision {
    let open_count = campaigns
        .iter()
        .filter(|(status, _)| is_open(status))
        .count();
    if project_status == "RETIRED" {
        if reopen && open_count > 0 && blocked_reason.is_none() {
            return Decision {
                to_status: Some("CAMPAIGNING"),
                reason: format!("{open_count} camp được mở lại (hoàn tác)"),
                needs_review: false,
            };
        }
        return none();
    }
    if project_status != "CAMPAIGNING" || open_count > 0 {
        return none();
    }
    if let Some(reason) = blocked_reason {
        return Decision {
            to_status: Some("RETIRED"),
            reason: format!("{reason} — không còn camp mở ({} camp)", campaigns.len()),
            needs_review: false,
        };
    }
    if campaigns.is_empty() {
        return none();
    }
    if campaigns
        .iter()
        .any(|(status, reason)| ended_by_loss(status, *reason))
    {
        return Decision {
            to_status: Some("RETIRED"),
            reason: format!(
                "Mọi camp đã kết thúc, có camp rớt test / lỗ ({} camp)",
                campaigns.len()
            ),
            needs_review: false,
        };
    }
    Decision {
        to_status: None,
        reason: "Mọi camp đã kết thúc (không camp nào lỗ)".into(),
        needs_review: true,
    }
}

/// `decide_project_status` only moves a program that is already CAMPAIGNING or RETIRED.
/// Launch is the missing step: an open campaign promotes any earlier status to
/// CAMPAIGNING, and a loss with no open campaign retires it.
pub fn infer_status(
    project_status: &str,
    campaigns: &[(&str, Option<&str>)],
    reopen: bool,
    blocked_reason: Option<&str>,
) -> Decision {
    let decision = decide_project_status(project_status, campaigns, reopen, blocked_reason);
    if decision.to_status.is_some() || decision.needs_review {
        return decision;
    }
    let open_count = campaigns
        .iter()
        .filter(|(status, _)| is_open(status))
        .count();
    let operational = project_status == "CAMPAIGNING" || project_status == "RETIRED";
    if !operational && open_count > 0 && blocked_reason.is_none() {
        return Decision {
            to_status: Some("CAMPAIGNING"),
            reason: format!("{open_count} camp đang chạy"),
            needs_review: false,
        };
    }
    let loss = campaigns
        .iter()
        .any(|(status, reason)| ended_by_loss(status, *reason));
    if !operational
        && open_count == 0
        && !campaigns.is_empty()
        && (blocked_reason.is_some() || loss)
    {
        return Decision {
            to_status: Some("RETIRED"),
            reason: "Hết camp đang chạy".into(),
            needs_review: false,
        };
    }
    decision
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inference_follows_project_policy_rules() {
        let open = [("TESTING", None)];
        let loss = [("TEST_FAILED", None)];
        let stopped = [("STOPPED", Some("MANUAL"))];
        let unprofitable = [("STOPPED", Some("UNPROFITABLE"))];

        let reopen = decide_project_status("RETIRED", &open, true, None);
        assert_eq!(reopen.to_status, Some("CAMPAIGNING"));
        assert!(!reopen.reason.is_empty());
        assert!(decide_project_status("RETIRED", &open, false, None)
            .to_status
            .is_none());
        assert!(
            decide_project_status("RETIRED", &open, true, Some("affiliate_closed"))
                .to_status
                .is_none()
        );

        assert!(decide_project_status("DRAFT", &open, false, None)
            .to_status
            .is_none());
        assert!(decide_project_status("CAMPAIGNING", &open, false, None)
            .to_status
            .is_none());
        assert!(decide_project_status("CAMPAIGNING", &[], false, None)
            .to_status
            .is_none());

        assert_eq!(
            decide_project_status("CAMPAIGNING", &[], false, Some("ads_banned")).to_status,
            Some("RETIRED")
        );
        assert_eq!(
            decide_project_status("CAMPAIGNING", &loss, false, None).to_status,
            Some("RETIRED")
        );
        assert_eq!(
            decide_project_status("CAMPAIGNING", &unprofitable, false, None).to_status,
            Some("RETIRED")
        );
        let review = decide_project_status("CAMPAIGNING", &stopped, false, None);
        assert!(review.to_status.is_none());
        assert!(review.needs_review);
        assert!(!ended_by_loss("STOPPED", Some("PROGRAM_CLOSED")));
        assert!(is_open("WINNER"));
        assert!(!is_open("STOPPED"));
    }

    #[test]
    fn launch_promotes_an_open_campaign_and_a_loss_retires() {
        assert_eq!(
            infer_status("APPROVED", &[("TESTING", None)], false, None).to_status,
            Some("CAMPAIGNING")
        );
        assert_eq!(
            infer_status("DRAFT", &[("ENABLED", None)], false, None).to_status,
            None
        );
        let (status, reason) = fact_from_ads_status("ENABLED");
        assert_eq!(
            infer_status("DRAFT", &[(status, reason)], false, None).to_status,
            Some("CAMPAIGNING")
        );
        assert_eq!(
            infer_status("APPROVED", &[("TEST_FAILED", None)], false, None).to_status,
            Some("RETIRED")
        );
        assert!(
            infer_status("DRAFT", &[("STOPPED", Some("MANUAL"))], false, None)
                .to_status
                .is_none()
        );
        assert!(infer_status("RETIRED", &[("TESTING", None)], false, None)
            .to_status
            .is_none());
    }
}
