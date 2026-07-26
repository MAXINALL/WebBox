use chrono::{DateTime, Local, Datelike, Timelike};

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

fn field_matches(field: &str, value: i32, min_val: i32, max_val: i32) -> bool {
    if field == "*" {
        return true;
    }

    // 处理列表（逗号分隔）
    if field.contains(',') {
        return field.split(',').any(|part| field_matches(part.trim(), value, min_val, max_val));
    }

    // 处理步长如 */5 或 1-30/5
    if field.contains('/') {
        let parts: Vec<&str> = field.split('/').collect();
        if parts.len() == 2 {
            let step: i32 = match parts[1].parse() {
                Ok(s) => s,
                Err(_) => return false,
            };
            if step <= 0 {
                return false;
            }

            if parts[0] == "*" {
                return (value - min_val) % step == 0;
            } else if parts[0].contains('-') {
                let range: Vec<&str> = parts[0].split('-').collect();
                if range.len() == 2 {
                    let start: i32 = range[0].parse().unwrap_or(min_val);
                    let end: i32 = range[1].parse().unwrap_or(max_val);
                    if value >= start && value <= end {
                        return (value - start) % step == 0;
                    }
                }
            }
        }
        return false;
    }

    // 处理范围如 1-5
    if field.contains('-') {
        let range: Vec<&str> = field.split('-').collect();
        if range.len() == 2 {
            let start: i32 = match range[0].parse() {
                Ok(s) => s,
                Err(_) => return false,
            };
            let end: i32 = match range[1].parse() {
                Ok(e) => e,
                Err(_) => return false,
            };
            
            // 解决周日 0 和 7 的边界等价关系
            if max_val == 7 && value == 0 && end == 7 {
                return true;
            }
            return value >= start && value <= end;
        }
        return false;
    }

    // 精确数值匹配
    if let Ok(target) = field.parse::<i32>() {
        if max_val == 7 && value == 0 && target == 7 {
            return true;
        }
        return value == target;
    }

    false
}
