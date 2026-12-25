#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Claude runs `lacrax permission <folder> <seconds>` each time it needs a permission.
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).is_some_and(|a| a == "permission") {
        return lacrax_lib::claude::permissions::hook(args.get(2), args.get(3));
    }
    // And Lacrax, `lacrax codex <folder>` for each turn of Codex: it stays when the window closes.
    if args.get(1).is_some_and(|a| a == "codex") {
        return lacrax_lib::codex::run(args.get(2));
    }
    lacrax_lib::run();
}
