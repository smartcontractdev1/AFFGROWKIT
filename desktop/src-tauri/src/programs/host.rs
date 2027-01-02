/// Host of `website_url`: lower case, drop scheme, path, query, port and a leading `www.`.
/// A host without a dot, or an invalid label, is `None`. Subdomains stay.
pub fn program_domain(value: Option<&str>) -> Option<String> {
    let raw = value?.trim();
    if raw.is_empty() {
        return None;
    }
    let mut text = raw.to_lowercase();
    for prefix in ["https://", "http://"] {
        if let Some(rest) = text.strip_prefix(prefix) {
            text = rest.to_string();
            break;
        }
    }
    let end = text.find(['/', '?', '#']).unwrap_or(text.len());
    text.truncate(end);
    let end = text.find(':').unwrap_or(text.len());
    text.truncate(end);
    text = text
        .trim_matches(|ch: char| ch == '.' || ch == ' ')
        .to_string();
    if let Some(rest) = text.strip_prefix("www.") {
        text = rest.to_string();
    }
    if usable(&text) {
        Some(text)
    } else {
        None
    }
}

fn usable(text: &str) -> bool {
    if text.is_empty()
        || text.len() > 255
        || !text.contains('.')
        || text.chars().any(char::is_whitespace)
    {
        return false;
    }
    for label in text.split('.') {
        if label.is_empty() {
            return false;
        }
        let mut chars = label.chars();
        let first = chars.next().unwrap();
        let last = label.chars().next_back().unwrap();
        if first == '-' || last == '-' {
            return false;
        }
        if label.chars().any(|ch| !(ch.is_alphanumeric() || ch == '-')) {
            return false;
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn domain_strips_www_port_and_path_and_keeps_subdomains() {
        assert_eq!(
            program_domain(Some("https://www.Example.com/path?q=1")),
            Some("example.com".into())
        );
        assert_eq!(
            program_domain(Some("http://shop.meross.com:443/a")),
            Some("shop.meross.com".into())
        );
        assert_eq!(
            program_domain(Some("example.com")),
            Some("example.com".into())
        );
        assert_eq!(program_domain(Some("localhost")), None);
        assert_eq!(program_domain(Some("")), None);
        assert_eq!(program_domain(Some("https://")), None);
        assert_eq!(program_domain(None), None);
    }
}
