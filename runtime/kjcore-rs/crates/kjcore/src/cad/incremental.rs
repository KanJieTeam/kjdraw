//! Staging and atomic updates share the ordinary KJD parser and graph validator.
use super::{
    expect_object, json_shape, take_string, take_u64, CadDocument, CadModelError, CadObject,
    CadValue,
};
use std::{cell::OnceCell, collections::BTreeMap};

fn invalid(reason: &str) -> CadModelError {
    CadModelError::InvalidOperation(reason.into())
}

/// A staging area is never a live document. Cross-batch references are legal
/// until finish. After any failed append the only valid action is to drop it.
pub struct CadDocumentImport {
    staged: Option<CadDocument>,
    count: usize,
}

impl CadDocumentImport {
    pub fn begin(envelope: &str, count: usize) -> Result<Self, CadModelError> {
        let root = expect_object(CadValue::parse_json(envelope)?, "KJD")?;
        if root.contains_key("objects") {
            return Err(invalid("batch envelope must omit objects"));
        }
        Ok(Self {
            staged: Some(CadDocument::from_envelope(root)?),
            count,
        })
    }

    pub fn append(&mut self, input: &str) -> Result<(), CadModelError> {
        let mut doc = self
            .staged
            .take()
            .ok_or_else(|| invalid("aborted import"))?;
        let batch = expect_object(CadValue::parse_json(input)?, "objects")?;
        if batch.is_empty() || batch.len() > self.count - doc.objects.len() {
            return Err(invalid("unexpected object batch size"));
        }
        for (id, value) in batch {
            let object = CadObject::from_value(value, &format!("objects.{id}"))?;
            if object.id != id {
                return Err(invalid("object key and ID must match"));
            }
            if doc.objects.insert(id.clone(), object).is_some() {
                return Err(CadModelError::DuplicateObject(id));
            }
        }
        self.staged = Some(doc);
        Ok(())
    }

    pub fn finish(self) -> Result<CadDocument, CadModelError> {
        let doc = self.staged.ok_or_else(|| invalid("aborted import"))?;
        if doc.objects.len() != self.count {
            return Err(invalid("incomplete object import"));
        }
        doc.validate()?;
        Ok(doc)
    }

    pub fn finish_session(self) -> Result<CadDocumentSession, CadModelError> {
        self.finish().map(CadDocumentSession::validated)
    }
}

/// A validated graph with no mutable escape hatch. Plain CadDocument fields
/// are public, so only this wrapper can reuse validation of a previous revision.
pub struct CadDocumentSession {
    document: CadDocument,
    fingerprint: OnceCell<String>,
}

impl CadDocumentSession {
    fn validated(document: CadDocument) -> Self {
        Self {
            document,
            fingerprint: OnceCell::new(),
        }
    }

    pub fn from_kjd_json(input: &str) -> Result<Self, CadModelError> {
        CadDocument::from_kjd_json(input).map(Self::validated)
    }

    pub fn document(&self) -> &CadDocument {
        &self.document
    }

    pub fn serialize(&self) -> Result<String, CadModelError> {
        self.document.serialize_validated()
    }

    pub fn fingerprint(&self) -> Result<String, CadModelError> {
        if let Some(cached) = self.fingerprint.get() {
            return Ok(cached.clone());
        }
        let hash = self.document.fingerprint()?;
        let _ = self.fingerprint.set(hash.clone());
        Ok(hash)
    }

    pub fn accept_candidate(
        &mut self,
        expected: u64,
        candidate: Self,
    ) -> Result<(), CadModelError> {
        self.document
            .check_successor(expected, &candidate.document)?;
        *self = candidate;
        Ok(())
    }

    pub fn commit_object_delta(
        &mut self,
        expected: u64,
        input: &str,
    ) -> Result<String, CadModelError> {
        let receipt = self.document.apply_object_delta(expected, input, true)?;
        self.fingerprint.take();
        Ok(receipt)
    }
}

// Keep this list in sync with CadDocument::validation_issues. For these
// primitive entities the only validated payload reference is layerId. An
// unchanged ID, type, owner, handle and layer preserve all inbound edges,
// ownership chains and table membership. New types take the full graph path.
fn preserves_graph(before: &CadObject, after: &CadObject) -> bool {
    before.kind == "entity"
        && before.kind == after.kind
        && before.id == after.id
        && before.handle == after.handle
        && before.owner_id == after.owner_id
        && before.erased == after.erased
        && before.name == after.name
        && before.object_type == after.object_type
        && matches!(
            after.object_type.as_str(),
            "LINE"
                | "CIRCLE"
                | "ARC"
                | "POINT"
                | "RAY"
                | "XLINE"
                | "ELLIPSE"
                | "LWPOLYLINE"
                | "POLYLINE"
                | "SPLINE"
                | "TEXT"
                | "MTEXT"
        )
        && before.payload.get("layerId") == after.payload.get("layerId")
}

impl CadDocument {
    /// Page by BTree key, never by an offset that would re-scan older records.
    /// The first request uses JSON null. Later requests quote the previous ID.
    pub fn export_page(&self, cursor: &str) -> Result<String, CadModelError> {
        use std::ops::Bound::{Excluded, Unbounded};
        let mut page = String::from("{");
        let start = match CadValue::parse_json(cursor)? {
            CadValue::Null => {
                page.push_str("\"count\":");
                page.push_str(&self.objects.len().to_string());
                page.push_str(",\"metadata\":");
                super::write_json(&CadValue::Object(self.envelope()), &mut page)?;
                page.push(',');
                Unbounded
            }
            CadValue::String(key) => Excluded(key),
            _ => return Err(invalid("expected an object ID or null cursor")),
        };
        page.push_str("\"records\":[");
        for (index, (_, object)) in self.objects.range((start, Unbounded)).take(512).enumerate() {
            if index != 0 {
                page.push(',');
            }
            object.write_json(&mut page)?;
        }
        page.push_str("]}");
        Ok(page)
    }

    /// Apply changed records without cloning the document or rewriting history.
    /// The returned JSON describes only accepted fields, including parser defaults.
    pub fn commit_object_delta(
        &mut self,
        expected: u64,
        input: &str,
    ) -> Result<String, CadModelError> {
        self.apply_object_delta(expected, input, false)
    }

    fn apply_object_delta(
        &mut self,
        expected: u64,
        input: &str,
        validated_base: bool,
    ) -> Result<String, CadModelError> {
        if self.revision != expected {
            return Err(CadModelError::RevisionConflict {
                expected,
                actual: self.revision,
            });
        }
        let mut delta = expect_object(CadValue::parse_json(input)?, "delta")?;
        let next = expected
            .checked_add(1)
            .ok_or_else(|| invalid("revision exhausted"))?;
        if take_string(&mut delta, "documentId", "delta")? != self.document_id
            || take_u64(&mut delta, "revision", "delta")? != next
        {
            return Err(invalid("mismatched document or revision"));
        }
        let record = delta
            .remove("record")
            .ok_or_else(|| invalid("missing revision record"))?;
        if record.get("revision").and_then(CadValue::as_u64) != Some(next) {
            return Err(invalid("mismatched history revision"));
        }
        let changes = expect_object(
            delta
                .remove("objects")
                .ok_or_else(|| json_shape("delta.objects", "required"))?,
            "objects",
        )?;
        let mut header = delta.remove("header");
        let mut metadata = delta.remove("metadata");
        if !delta.is_empty() {
            return Err(invalid("unknown delta property"));
        }

        // Parse and prepare the canonical receipt before the first mutation.
        let mut updates = Vec::with_capacity(changes.len());
        let mut accepted = BTreeMap::new();
        for (id, value) in changes {
            let object = if value == CadValue::Null {
                if !self.objects.contains_key(&id) {
                    return Err(CadModelError::MissingObject(id));
                }
                None
            } else {
                let parsed = CadObject::from_value(value, &format!("objects.{id}"))?;
                if parsed.id != id {
                    return Err(invalid("object key and ID must match"));
                }
                Some(parsed)
            };
            accepted.insert(
                id.clone(),
                object.as_ref().map_or(CadValue::Null, CadObject::to_value),
            );
            updates.push((id, object));
        }
        let mut receipt = BTreeMap::from([
            ("documentId".into(), self.document_id.clone().into()),
            ("revision".into(), next.into()),
            ("record".into(), record.clone()),
            ("objects".into(), CadValue::Object(accepted)),
        ]);
        if let Some(value) = &header {
            receipt.insert("header".into(), value.clone());
        }
        if let Some(value) = &metadata {
            receipt.insert("metadata".into(), value.clone());
        }
        let json = CadValue::Object(receipt).to_json()?;
        if json.len() > i32::MAX as usize {
            return Err(invalid("delta receipt exceeds ABI limit"));
        }

        // Metadata only needs to be an object. A changed HANDSEED can depend
        // on any existing handle, so route it through the general validator.
        let unchanged_graph = validated_base
            && metadata.as_ref().is_none_or(|m| m.as_object().is_some())
            && header
                .as_ref()
                .is_none_or(|h| h.get("handseed") == self.header.get("handseed"))
            && updates.iter().all(|(id, replacement)| {
                self.objects
                    .get(id)
                    .zip(replacement.as_ref())
                    .is_some_and(|(before, after)| preserves_graph(before, after))
            });

        // Each swap leaves the prior value in the journal. Applying it a
        // second time rolls back insertions, removals and replacements alike.
        let mut swap = |doc: &mut Self| {
            for (id, replacement) in &mut updates {
                *replacement = match replacement.take() {
                    Some(object) => doc.objects.insert(id.clone(), object),
                    None => doc.objects.remove(id),
                };
            }
            if let Some(value) = &mut header {
                std::mem::swap(&mut doc.header, value);
            }
            if let Some(value) = &mut metadata {
                std::mem::swap(&mut doc.metadata, value);
            }
        };
        swap(self);
        self.revision = next;
        self.revisions.push(record);
        if !unchanged_graph {
            if let Err(error) = self.validate() {
                self.revisions.pop();
                self.revision = expected;
                swap(self);
                return Err(error);
            }
        }
        Ok(json)
    }
}
