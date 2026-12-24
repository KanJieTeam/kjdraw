//! Staging and atomic updates share the ordinary KJD parser and graph validator.
use super::{
    expect_object, json_shape, take_string, take_u64, CadDocument, CadModelError, CadObject,
    CadValue,
};
use std::collections::BTreeMap;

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
}

impl CadDocument {
    /// Page by BTree key, never by an offset that would re-scan older records.
    /// The first request uses JSON null. Later requests quote the previous ID.
    pub fn export_page(&self, cursor: &str) -> Result<String, CadModelError> {
        use std::ops::Bound::{Excluded, Unbounded};
        let mut page = BTreeMap::new();
        let start = match CadValue::parse_json(cursor)? {
            CadValue::Null => {
                page.insert("metadata".into(), CadValue::Object(self.envelope()));
                page.insert("count".into(), CadValue::from(self.objects.len() as u64));
                Unbounded
            }
            CadValue::String(key) => Excluded(key),
            _ => return Err(invalid("expected an object ID or null cursor")),
        };
        let records = self
            .objects
            .range((start, Unbounded))
            .take(512)
            .map(|(_, object)| object.to_value())
            .collect();
        page.insert("records".into(), CadValue::Array(records));
        CadValue::Object(page).to_json()
    }

    /// Apply changed records without cloning the document or rewriting history.
    /// The returned JSON describes only accepted fields, including parser defaults.
    pub fn commit_object_delta(
        &mut self,
        expected: u64,
        input: &str,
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
        if let Err(error) = self.validate() {
            self.revisions.pop();
            self.revision = expected;
            swap(self);
            return Err(error);
        }
        Ok(json)
    }
}
