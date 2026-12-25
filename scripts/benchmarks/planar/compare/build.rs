fn main() {
    println!("cargo:rerun-if-changed=adapter.cpp");
    let headers = std::env::var("DEP_CLIPPER2_INCLUDE").expect("clipper2-src headers");
    // Canonicalize adds a Windows verbatim prefix that MSVC's -I rejects.
    let include = headers.strip_prefix(r"\\?\").unwrap_or(&headers);
    cc::Build::new()
        .cpp(true)
        .std("c++17")
        .flag_if_supported("/EHsc")
        .include(include)
        .file("adapter.cpp")
        .compile("clipper2_adapter");
}
