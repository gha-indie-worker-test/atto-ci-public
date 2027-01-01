//! Reads and checks event-sourced durable actors.
//!
//! The other files here are exact copies from `frontend/src` in atto-source.llvm, at
//! the commit in `SOURCE`. Change them there, then copy them again. CI compares them.
//! All compilers must agree on this form, because they share the stored data.
#![allow(dead_code)]

mod diag;
pub mod event_sourced;
mod lexer;
