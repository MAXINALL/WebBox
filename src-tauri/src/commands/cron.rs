use chrono::{DateTime, Datelike, Local, Timelike};

/// 判断指定的 standard 5-part cron 表达式是否在特定时间 match
pub fn matches_cron(cron: &str, time: DateTime<Local>) -> bool {
    let parts: Vec<&str> = cron.trim().split_whitespace().collect();
    if parts.len() != 5 {
        return false;
    }

    let min = time.minute() as i32;
    let hour = time.hour() as i32;
    let day = time.day() as i32;
    let month = time.month() as i32;
    // chrono 周日为 0，符合标准 Cron 0 和 7 的约定
    let wday = time.weekday().num_days_from_sunday() as i32;

    field_matches(parts[0], min, 0, 59)
        && field_matches(parts[1], hour, 0, 23)
        && field_matches(parts[2], day, 1, 31)
        && field_matches(parts[3], month, 1, 12)
        && field_matches(parts[4], wday, 0, 7)
}

fn normalize_value(val: i32, max_val: i32) -> i32 {
    if max_val == 7 && val == 7 {
        0
    } else {
        val
    }
}

fn field_matches(field: &str, raw_value: i32, min_val: i32, max_val: i32) -> bool {
    if field == "*" {
        return true;
    }

    // 处理列表（逗号分隔）
    if field.contains(',') {
        return field
            .split(',')
            .any(|part| field_matches(part.trim(), raw_value, min_val, max_val));
    }

    let value = normalize_value(raw_value, max_val);

    // 处理步长如 */5、1-30/5 或 5/15
    if field.contains('/') {
        let parts: Vec<&str> = field.split('/').collect();
        if parts.len() != 2 {
            return false;
        }
        let step: i32 = match parts[1].parse() {
            Ok(s) if s > 0 => s,
            _ => return false,
        };

        if parts[0] == "*" {
            return (value - min_val) >= 0 && (value - min_val) % step == 0;
        } else if parts[0].contains('-') {
            let range: Vec<&str> = parts[0].split('-').collect();
            if range.len() != 2 {
                return false;
            }
            let Ok(start) = range[0].parse::<i32>() else {
                return false;
            };
            let Ok(end) = range[1].parse::<i32>() else {
                return false;
            };
            if start < min_val || end > max_val || start > end {
                return false;
            }
            if raw_value >= start && raw_value <= end {
                return (raw_value - start) % step == 0;
            }
            if max_val == 7 && raw_value == 0 && end == 7 {
                return (7 - start) % step == 0;
            }
            return false;
        } else if let Ok(start) = parts[0].parse::<i32>() {
            if start < min_val || start > max_val {
                return false;
            }
            let norm_start = normalize_value(start, max_val);
            return value >= norm_start && (value - norm_start) % step == 0;
        }
        return false;
    }

    // 处理范围如 1-5
    if field.contains('-') {
        let range: Vec<&str> = field.split('-').collect();
        if range.len() != 2 {
            return false;
        }
        let Ok(start) = range[0].parse::<i32>() else {
            return false;
        };
        let Ok(end) = range[1].parse::<i32>() else {
            return false;
        };
        if start < min_val || end > max_val || start > end {
            return false;
        }
        if max_val == 7 && raw_value == 0 && end == 7 {
            return true;
        }
        return raw_value >= start && raw_value <= end;
    }

    // 精确数值匹配
    if let Ok(target) = field.parse::<i32>() {
        if target < min_val || target > max_val {
            return false;
        }
        return value == normalize_value(target, max_val);
    }

    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn cron_rejects_malformed_ranges() {
        let dt = Local.with_ymd_and_hms(2026, 12, 20, 10, 30, 0).unwrap(); // 2026-12-20 is Sunday (wday=0)
        assert!(!matches_cron("abc-def/5 * * * *", dt));
        assert!(!matches_cron("10-5 * * * *", dt));
        assert!(!matches_cron("*/0 * * * *", dt));
        assert!(!matches_cron("* * *", dt));
    }

    #[test]
    fn cron_matches_valid_expressions() {
        let dt = Local.with_ymd_and_hms(2026, 12, 20, 10, 30, 0).unwrap();
        assert!(matches_cron("30 10 * * 0", dt));
        assert!(matches_cron("30 10 * * 7", dt));
        assert!(matches_cron("*/15 8-12 20 12 0", dt));
        assert!(matches_cron("15/15 * * * *", dt));
        assert!(!matches_cron("31 10 * * *", dt));
    }
}
