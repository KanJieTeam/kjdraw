use crate::solid::{Point3, SolidMesh};
use std::borrow::Cow;
use std::collections::{BTreeMap, BTreeSet};
use std::fmt;

pub const KJD_SCHEMA: &str = "com.kanjie.kjdraw.document";
pub const KJD_SCHEMA_VERSION: u64 = 1;

const REQUIRED_TABLES: [&str; 7] = [
    "layers",
    "linetypes",
    "textStyles",
    "dimensionStyles",
    "ucs",
    "views",
    "blockRecords",
];

const OBJECT_KINDS: [&str; 9] = [
    "entity",
    "table-record",
    "block-record",
    "layout",
    "dictionary",
    "xrecord",
    "group",
    "custom",
    "proxy",
];

/// Dependency-free JSON value used by the KJD file intermediate model.
/// BTreeMap makes emitted KJD deterministic on native and WASM targets.
#[derive(Clone, Debug, PartialEq)]
pub enum CadValue {
    Null,
    Bool(bool),
    Number(f64),
    String(String),
    Array(Vec<CadValue>),
    Object(BTreeMap<String, CadValue>),
}

impl Default for CadValue {
    fn default() -> Self {
        Self::Null
    }
}

impl CadValue {
    pub fn object() -> Self {
        Self::Object(BTreeMap::new())
    }
    pub fn array() -> Self {
        Self::Array(Vec::new())
    }
    pub fn as_object(&self) -> Option<&BTreeMap<String, CadValue>> {
        if let Self::Object(value) = self {
            Some(value)
        } else {
            None
        }
    }
    pub fn as_object_mut(&mut self) -> Option<&mut BTreeMap<String, CadValue>> {
        if let Self::Object(value) = self {
            Some(value)
        } else {
            None
        }
    }
    pub fn as_array(&self) -> Option<&[CadValue]> {
        if let Self::Array(value) = self {
            Some(value)
        } else {
            None
        }
    }
    pub fn as_str(&self) -> Option<&str> {
        if let Self::String(value) = self {
            Some(value)
        } else {
            None
        }
    }
    pub fn as_bool(&self) -> Option<bool> {
        if let Self::Bool(value) = self {
            Some(*value)
        } else {
            None
        }
    }
    pub fn as_u64(&self) -> Option<u64> {
        match self {
            Self::Number(value)
                if value.is_finite()
                    && *value >= 0.0
                    && value.fract() == 0.0
                    && *value <= u64::MAX as f64 =>
            {
                Some(*value as u64)
            }
            _ => None,
        }
    }
    pub fn as_f64(&self) -> Option<f64> {
        match self {
            Self::Number(value) if value.is_finite() => Some(*value),
            _ => None,
        }
    }
    pub fn get(&self, key: &str) -> Option<&CadValue> {
        self.as_object()?.get(key)
    }
    pub fn to_json(&self) -> Result<String, CadModelError> {
        let mut output = String::new();
        write_json(self, &mut output)?;
        Ok(output)
    }
    pub fn parse_json(input: &str) -> Result<Self, CadModelError> {
        JsonParser::new(input).parse()
    }
}

impl From<&str> for CadValue {
    fn from(value: &str) -> Self {
        Self::String(value.to_owned())
    }
}

impl From<String> for CadValue {
    fn from(value: String) -> Self {
        Self::String(value)
    }
}

impl From<bool> for CadValue {
    fn from(value: bool) -> Self {
        Self::Bool(value)
    }
}

impl From<u64> for CadValue {
    fn from(value: u64) -> Self {
        Self::Number(value as f64)
    }
}

impl From<usize> for CadValue {
    fn from(value: usize) -> Self {
        Self::Number(value as f64)
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ValidationIssue {
    pub path: String,
    pub message: String,
}

impl ValidationIssue {
    fn new(path: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            path: path.into(),
            message: message.into(),
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum CadModelError {
    Json { offset: usize, message: String },
    InvalidDocument(Vec<ValidationIssue>),
    RevisionConflict { expected: u64, actual: u64 },
    DuplicateObject(String),
    MissingObject(String),
    InvalidOperation(String),
}

impl fmt::Display for CadModelError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Json { offset, message } => {
                write!(formatter, "invalid JSON at byte {offset}: {message}")
            }
            Self::InvalidDocument(issues) => write!(
                formatter,
                "invalid KJD document ({} issue(s))",
                issues.len()
            ),
            Self::RevisionConflict { expected, actual } => write!(
                formatter,
                "revision conflict: expected {expected}, actual {actual}"
            ),
            Self::DuplicateObject(id) => write!(formatter, "object already exists: {id}"),
            Self::MissingObject(id) => write!(formatter, "object does not exist: {id}"),
            Self::InvalidOperation(message) => formatter.write_str(message),
        }
    }
}

impl std::error::Error for CadModelError {}

#[derive(Clone, Debug, PartialEq)]
pub struct CadObject {
    pub id: String,
    pub handle: String,
    pub kind: String,
    pub object_type: String,
    pub owner_id: Option<String>,
    pub name: Option<String>,
    pub payload: CadValue,
    pub extension: CadValue,
    pub erased: bool,
    pub source: CadValue,
    pub extra: BTreeMap<String, CadValue>,
}

// Collect the common fields without allocating a temporary string key or a
// BTreeMap node for each. Unknown fields still use the canonical sorted map.
#[derive(Default)]
struct ObjectFields {
    id: Option<CadValue>,
    handle: Option<CadValue>,
    kind: Option<CadValue>,
    object_type: Option<CadValue>,
    owner_id: Option<CadValue>,
    name: Option<CadValue>,
    payload: Option<CadValue>,
    extension: Option<CadValue>,
    erased: Option<CadValue>,
    source: Option<CadValue>,
    extra: BTreeMap<String, CadValue>,
}

impl ObjectFields {
    fn insert(&mut self, key: Cow<'_, str>, value: CadValue) -> Option<CadValue> {
        let slot = match key.as_ref() {
            "id" => &mut self.id,
            "handle" => &mut self.handle,
            "kind" => &mut self.kind,
            "type" => &mut self.object_type,
            "ownerId" => &mut self.owner_id,
            "name" => &mut self.name,
            "payload" => &mut self.payload,
            "extension" => &mut self.extension,
            "erased" => &mut self.erased,
            "source" => &mut self.source,
            _ => return self.extra.insert(key.into_owned(), value),
        };
        slot.replace(value)
    }
}

impl CadObject {
    pub fn new(
        id: impl Into<String>,
        kind: impl Into<String>,
        object_type: impl Into<String>,
    ) -> Self {
        Self {
            id: id.into(),
            handle: String::new(),
            kind: kind.into(),
            object_type: object_type.into().to_ascii_uppercase(),
            owner_id: None,
            name: None,
            payload: CadValue::object(),
            extension: CadValue::Object(BTreeMap::from([
                ("hyperlinks".to_owned(), CadValue::array()),
                ("reactorIds".to_owned(), CadValue::array()),
                ("xdata".to_owned(), CadValue::object()),
                ("xrecordIds".to_owned(), CadValue::array()),
            ])),
            erased: false,
            source: CadValue::Null,
            extra: BTreeMap::new(),
        }
    }

    fn from_value(value: CadValue, path: &str) -> Result<Self, CadModelError> {
        let mut fields = ObjectFields::default();
        for (key, value) in expect_object(value, path)? {
            fields.insert(Cow::Owned(key), value);
        }
        Self::from_fields(fields, path)
    }

    fn from_fields(fields: ObjectFields, path: &str) -> Result<Self, CadModelError> {
        let id = required_string(fields.id, "id", path)?;
        let mut handle = required_string(fields.handle, "handle", path)?;
        handle.make_ascii_uppercase();
        let kind = required_string(fields.kind, "kind", path)?;
        let mut object_type = required_string(fields.object_type, "type", path)?;
        object_type.make_ascii_uppercase();
        let owner_id = optional_string(fields.owner_id, "ownerId", path)?;
        let name = optional_string(fields.name, "name", path)?;
        let payload = fields.payload.unwrap_or_else(CadValue::object);
        let extension = fields.extension.unwrap_or_else(CadValue::object);
        let erased = match fields.erased {
            Some(CadValue::Bool(value)) => value,
            Some(_) => return Err(json_shape(path, "erased must be a boolean")),
            None => false,
        };
        let source = fields.source.unwrap_or(CadValue::Null);
        Ok(Self {
            id,
            handle,
            kind,
            object_type,
            owner_id,
            name,
            payload,
            extension,
            erased,
            source,
            extra: fields.extra,
        })
    }

    fn to_value(&self) -> CadValue {
        let mut value = self.extra.clone();
        value.insert("id".to_owned(), self.id.clone().into());
        value.insert("handle".to_owned(), self.handle.clone().into());
        value.insert("kind".to_owned(), self.kind.clone().into());
        value.insert("type".to_owned(), self.object_type.clone().into());
        value.insert(
            "ownerId".to_owned(),
            self.owner_id
                .clone()
                .map(CadValue::String)
                .unwrap_or(CadValue::Null),
        );
        value.insert(
            "name".to_owned(),
            self.name
                .clone()
                .map(CadValue::String)
                .unwrap_or(CadValue::Null),
        );
        value.insert("payload".to_owned(), self.payload.clone());
        value.insert("extension".to_owned(), self.extension.clone());
        value.insert("erased".to_owned(), self.erased.into());
        value.insert("source".to_owned(), self.source.clone());
        CadValue::Object(value)
    }

    // Write in the exact BTreeMap key order used by to_value(). Unknown keys
    // need the normal sorted merge, but most objects have only the base fields.
    fn write_json(&self, out: &mut String) -> Result<(), CadModelError> {
        if !self.extra.is_empty() {
            return write_json(&self.to_value(), out);
        }
        out.push_str(if self.erased {
            "{\"erased\":true"
        } else {
            "{\"erased\":false"
        });
        out.push_str(",\"extension\":");
        write_json(&self.extension, out)?;
        out.push_str(",\"handle\":");
        write_json_string(&self.handle, out);
        out.push_str(",\"id\":");
        write_json_string(&self.id, out);
        out.push_str(",\"kind\":");
        write_json_string(&self.kind, out);
        out.push_str(",\"name\":");
        write_optional_string(self.name.as_deref(), out);
        out.push_str(",\"ownerId\":");
        write_optional_string(self.owner_id.as_deref(), out);
        out.push_str(",\"payload\":");
        write_json(&self.payload, out)?;
        out.push_str(",\"source\":");
        write_json(&self.source, out)?;
        out.push_str(",\"type\":");
        write_json_string(&self.object_type, out);
        out.push('}');
        Ok(())
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct CadTable {
    pub record_ids: Vec<String>,
    pub current_id: Option<String>,
    pub extra: BTreeMap<String, CadValue>,
}

impl CadTable {
    fn from_value(value: CadValue, path: &str) -> Result<Self, CadModelError> {
        let mut table = expect_object(value, path)?;
        let record_ids = take_string_array(&mut table, "recordIds", path)?;
        let current_id = take_optional_string(&mut table, "currentId", path)?;
        Ok(Self {
            record_ids,
            current_id,
            extra: table,
        })
    }

    fn to_value(&self) -> CadValue {
        let mut value = self.extra.clone();
        value.insert("recordIds".to_owned(), string_array(&self.record_ids));
        value.insert(
            "currentId".to_owned(),
            self.current_id
                .clone()
                .map(CadValue::String)
                .unwrap_or(CadValue::Null),
        );
        CadValue::Object(value)
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct CadSpaces {
    pub model_space_id: String,
    pub paper_space_ids: Vec<String>,
    pub layout_ids: Vec<String>,
    pub active_layout_id: String,
    pub extra: BTreeMap<String, CadValue>,
}

impl CadSpaces {
    fn from_value(value: CadValue) -> Result<Self, CadModelError> {
        let path = "spaces";
        let mut spaces = expect_object(value, path)?;
        let model_space_id = take_string(&mut spaces, "modelSpaceId", path)?;
        let paper_space_ids = take_string_array(&mut spaces, "paperSpaceIds", path)?;
        let layout_ids = take_string_array(&mut spaces, "layoutIds", path)?;
        let active_layout_id = take_string(&mut spaces, "activeLayoutId", path)?;
        Ok(Self {
            model_space_id,
            paper_space_ids,
            layout_ids,
            active_layout_id,
            extra: spaces,
        })
    }

    fn to_value(&self) -> CadValue {
        let mut value = self.extra.clone();
        value.insert(
            "modelSpaceId".to_owned(),
            self.model_space_id.clone().into(),
        );
        value.insert(
            "paperSpaceIds".to_owned(),
            string_array(&self.paper_space_ids),
        );
        value.insert("layoutIds".to_owned(), string_array(&self.layout_ids));
        value.insert(
            "activeLayoutId".to_owned(),
            self.active_layout_id.clone().into(),
        );
        CadValue::Object(value)
    }
}

/// Canonical KJD intermediate model. Unknown entity payloads, proxy objects,
/// extension dictionaries and source metadata are retained as CadValue.
#[derive(Clone, Debug, PartialEq)]
pub struct CadDocument {
    pub schema: String,
    pub schema_version: u64,
    pub document_id: String,
    pub revision: u64,
    pub header: CadValue,
    pub tables: BTreeMap<String, CadTable>,
    pub spaces: CadSpaces,
    pub named_objects_dictionary_id: String,
    pub objects: BTreeMap<String, CadObject>,
    pub resources: CadValue,
    pub opaque_payloads: CadValue,
    pub revisions: Vec<CadValue>,
    pub metadata: CadValue,
    pub extra: BTreeMap<String, CadValue>,
}

mod incremental;
pub use incremental::{CadDocumentImport, CadDocumentSession};

impl CadDocument {
    pub fn from_kjd_json(input: &str) -> Result<Self, CadModelError> {
        let mut root = expect_object(CadValue::parse_json(input)?, "KJD")?;
        let values = expect_object(
            root.remove("objects")
                .ok_or_else(|| json_shape("KJD.objects", "value is required"))?,
            "objects",
        )?;
        let mut document = Self::from_envelope(root)?;
        for (id, value) in values {
            let object = CadObject::from_value(value, &format!("objects.{id}"))?;
            document.objects.insert(id, object);
        }
        document.validate()?;
        Ok(document)
    }

    fn from_envelope(mut root: BTreeMap<String, CadValue>) -> Result<Self, CadModelError> {
        let schema = take_string(&mut root, "schema", "KJD")?;
        let schema_version = take_u64(&mut root, "schemaVersion", "KJD")?;
        let document_id = take_string(&mut root, "documentId", "KJD")?;
        let revision = take_u64(&mut root, "revision", "KJD")?;
        let header = root
            .remove("header")
            .ok_or_else(|| json_shape("KJD.header", "value is required"))?;
        let table_values = expect_object(
            root.remove("tables")
                .ok_or_else(|| json_shape("KJD.tables", "value is required"))?,
            "tables",
        )?;
        let mut tables = BTreeMap::new();
        for (name, value) in table_values {
            tables.insert(
                name.clone(),
                CadTable::from_value(value, &format!("tables.{name}"))?,
            );
        }
        let spaces = CadSpaces::from_value(
            root.remove("spaces")
                .ok_or_else(|| json_shape("KJD.spaces", "value is required"))?,
        )?;
        let named_objects_dictionary_id =
            take_string(&mut root, "namedObjectsDictionaryId", "KJD")?;
        let objects = BTreeMap::new();
        let resources = root
            .remove("resources")
            .ok_or_else(|| json_shape("KJD.resources", "value is required"))?;
        let opaque_payloads = root
            .remove("opaquePayloads")
            .unwrap_or_else(CadValue::object);
        let revisions = match root.remove("revisions").unwrap_or_else(CadValue::array) {
            CadValue::Array(value) => value,
            _ => return Err(json_shape("KJD.revisions", "array is required")),
        };
        let metadata = root
            .remove("metadata")
            .ok_or_else(|| json_shape("KJD.metadata", "value is required"))?;
        let document = Self {
            schema,
            schema_version,
            document_id,
            revision,
            header,
            tables,
            spaces,
            named_objects_dictionary_id,
            objects,
            resources,
            opaque_payloads,
            revisions,
            metadata,
            extra: root,
        };
        Ok(document)
    }

    pub fn to_kjd_json(&self) -> Result<String, CadModelError> {
        self.validate()?;
        self.serialize_validated()
    }

    fn serialize_validated(&self) -> Result<String, CadModelError> {
        let mut output = String::new();
        self.write_canonical(false, |chunk| output.push_str(chunk))?;
        Ok(output)
    }

    // Preserve canonical ordering, including extension keys on either side
    // of "objects". Stream individual objects instead of cloning their tree.
    fn write_canonical(
        &self,
        fingerprint: bool,
        mut emit: impl FnMut(&str),
    ) -> Result<(), CadModelError> {
        let mut root = self.envelope_with_history(!fingerprint);
        root.insert("objects".into(), CadValue::Null);
        if fingerprint {
            if let Some(metadata) = root.get_mut("metadata").and_then(CadValue::as_object_mut) {
                metadata.insert("modifiedAt".into(), CadValue::Null);
            }
        }
        let mut buffer = String::from("{");
        for (index, (key, value)) in root.iter().enumerate() {
            if index != 0 {
                buffer.push(',');
            }
            write_json_string(key, &mut buffer);
            buffer.push(':');
            if key != "objects" {
                write_json(value, &mut buffer)?;
                continue;
            }
            buffer.push('{');
            for (index, (id, object)) in self.objects.iter().enumerate() {
                if index != 0 {
                    buffer.push(',');
                }
                write_json_string(id, &mut buffer);
                buffer.push(':');
                object.write_json(&mut buffer)?;
                if buffer.len() >= 32 * 1024 {
                    emit(&buffer);
                    buffer.clear();
                }
            }
            buffer.push('}');
        }
        buffer.push('}');
        emit(&buffer);
        Ok(())
    }

    fn envelope(&self) -> BTreeMap<String, CadValue> {
        self.envelope_with_history(true)
    }

    fn envelope_with_history(&self, include_history: bool) -> BTreeMap<String, CadValue> {
        let mut root = self.extra.clone();
        root.insert("schema".to_owned(), self.schema.clone().into());
        root.insert("schemaVersion".to_owned(), self.schema_version.into());
        root.insert("documentId".to_owned(), self.document_id.clone().into());
        root.insert(
            "revision".to_owned(),
            if include_history { self.revision } else { 0 }.into(),
        );
        root.insert("header".to_owned(), self.header.clone());
        root.insert(
            "tables".to_owned(),
            CadValue::Object(
                self.tables
                    .iter()
                    .map(|(name, table)| (name.clone(), table.to_value()))
                    .collect(),
            ),
        );
        root.insert("spaces".to_owned(), self.spaces.to_value());
        root.insert(
            "namedObjectsDictionaryId".to_owned(),
            self.named_objects_dictionary_id.clone().into(),
        );
        root.insert("resources".to_owned(), self.resources.clone());
        root.insert("opaquePayloads".to_owned(), self.opaque_payloads.clone());
        root.insert(
            "revisions".to_owned(),
            CadValue::Array(if include_history {
                self.revisions.clone()
            } else {
                Vec::new()
            }),
        );
        root.insert("metadata".to_owned(), self.metadata.clone());
        root
    }

    pub fn to_value(&self) -> CadValue {
        let mut root = self.envelope();
        root.insert(
            "objects".to_owned(),
            CadValue::Object(
                self.objects
                    .iter()
                    .map(|(id, object)| (id.clone(), object.to_value()))
                    .collect(),
            ),
        );
        CadValue::Object(root)
    }

    pub fn validate(&self) -> Result<(), CadModelError> {
        let issues = self.validation_issues();
        if issues.is_empty() {
            Ok(())
        } else {
            Err(CadModelError::InvalidDocument(issues))
        }
    }

    pub fn validation_issues(&self) -> Vec<ValidationIssue> {
        let mut issues = Vec::new();
        self.validate_header(&mut issues);
        // A numeric value and width preserve leading zeros and ignore case.
        let mut handles = BTreeMap::new();
        let mut greatest_handle = 0u64;
        self.validate_records(
            self.objects.iter(),
            |value, width, key| {
                greatest_handle = greatest_handle.max(value);
                handles.insert((value, width), key).cloned()
            },
            &mut issues,
        );
        self.validate_handseed(greatest_handle, &mut issues);
        self.validate_cycles(self.objects.iter(), &mut issues);
        self.validate_tables(&mut issues);
        self.validate_compound_attributes(self.objects.values(), &mut issues);
        self.validate_space_registry(&mut issues);
        self.validate_space_records(self.objects.values(), &mut issues);
        issues
    }

    fn validate_header(&self, issues: &mut Vec<ValidationIssue>) {
        if self.schema != KJD_SCHEMA {
            issues.push(ValidationIssue::new(
                "schema",
                format!("expected {KJD_SCHEMA}"),
            ));
        }
        if self.schema_version != KJD_SCHEMA_VERSION {
            issues.push(ValidationIssue::new(
                "schemaVersion",
                format!("unsupported schema version: {}", self.schema_version),
            ));
        }
        if self.document_id.trim().is_empty() {
            issues.push(ValidationIssue::new(
                "documentId",
                "document id is required",
            ));
        }
        if self.header.as_object().is_none() {
            issues.push(ValidationIssue::new("header", "object is required"));
        }
        if self.resources.as_object().is_none() {
            issues.push(ValidationIssue::new("resources", "object is required"));
        }
        if self.metadata.as_object().is_none() {
            issues.push(ValidationIssue::new("metadata", "object is required"));
        }
    }

    fn validate_records<'a>(
        &self,
        records: impl Iterator<Item = (&'a String, &'a CadObject)>,
        mut check_handle: impl FnMut(u64, usize, &'a String) -> Option<String>,
        issues: &mut Vec<ValidationIssue>,
    ) {
        for (key, object) in records {
            if object.id != *key {
                issues.push(ValidationIssue::new(
                    format!("objects.{key}.id"),
                    "object key and id must match",
                ));
            }
            if !OBJECT_KINDS.contains(&object.kind.as_str()) {
                issues.push(ValidationIssue::new(
                    format!("objects.{key}.kind"),
                    format!("unsupported object kind: {}", object.kind),
                ));
            }
            if object.object_type.trim().is_empty() {
                issues.push(ValidationIssue::new(
                    format!("objects.{key}.type"),
                    "object type is required",
                ));
            }
            match parse_handle(&object.handle) {
                Ok(handle) => {
                    if let Some(other) = check_handle(handle, object.handle.len(), key) {
                        issues.push(ValidationIssue::new(
                            format!("objects.{key}.handle"),
                            format!("duplicate handle shared with {other}"),
                        ));
                    }
                }
                Err(message) => issues.push(ValidationIssue::new(
                    format!("objects.{key}.handle"),
                    message,
                )),
            }
            let owner = object.owner_id.as_ref().and_then(|id| self.objects.get(id));
            if let Some(owner_id) = &object.owner_id {
                if owner_id == key {
                    issues.push(ValidationIssue::new(
                        format!("objects.{key}.ownerId"),
                        "object cannot own itself",
                    ));
                }
                if owner.is_none() {
                    issues.push(ValidationIssue::new(
                        format!("objects.{key}.ownerId"),
                        format!("missing owner: {owner_id}"),
                    ));
                }
            }
            if object.kind == "entity" {
                match owner {
                    Some(owner) if owner.kind == "block-record" => {}
                    _ => issues.push(ValidationIssue::new(
                        format!("objects.{key}.ownerId"),
                        "entity owner must be a block record",
                    )),
                }
                if let Some(layer_id) = object.payload.get("layerId").and_then(CadValue::as_str) {
                    if !self
                        .tables
                        .get("layers")
                        .map(|table| table.record_ids.iter().any(|id| id == layer_id))
                        .unwrap_or(false)
                    {
                        issues.push(ValidationIssue::new(
                            format!("objects.{key}.payload.layerId"),
                            format!("entity layer is not registered: {layer_id}"),
                        ));
                    }
                }
                if object.object_type == "SOLID3D" {
                    if let Err(message) = validate_solid3d_payload(&object.payload) {
                        issues.push(ValidationIssue::new(
                            format!("objects.{key}.payload"),
                            message,
                        ));
                    }
                }
            }
        }
    }

    fn validate_handseed(&self, greatest_handle: u64, issues: &mut Vec<ValidationIssue>) {
        match self
            .header
            .get("handseed")
            .and_then(CadValue::as_str)
            .map(parse_handle)
        {
            Some(Ok(handseed)) if handseed > greatest_handle => {}
            Some(Ok(_)) => issues.push(ValidationIssue::new(
                "header.handseed",
                "HANDSEED must be greater than every allocated handle",
            )),
            Some(Err(message)) => issues.push(ValidationIssue::new("header.handseed", message)),
            None => issues.push(ValidationIssue::new(
                "header.handseed",
                "hexadecimal HANDSEED is required",
            )),
        }
    }

    fn validate_cycles<'a>(
        &self,
        records: impl Iterator<Item = (&'a String, &'a CadObject)>,
        issues: &mut Vec<ValidationIssue>,
    ) {
        for (id, object) in records {
            // A direct child of an unowned root cannot participate in a cycle.
            let mut owner_id = object.owner_id.as_deref();
            if owner_id
                .and_then(|owner| self.objects.get(owner))
                .is_none_or(|parent| parent.owner_id.is_none())
            {
                continue;
            }
            let mut visited = BTreeSet::from([id.as_str()]);
            while let Some(owner) = owner_id {
                if !visited.insert(owner) {
                    issues.push(ValidationIssue::new(
                        format!("objects.{id}.ownerId"),
                        "ownership cycle detected",
                    ));
                    break;
                }
                owner_id = self
                    .objects
                    .get(owner)
                    .and_then(|object| object.owner_id.as_deref());
            }
        }
    }

    fn validate_tables(&self, issues: &mut Vec<ValidationIssue>) {
        for name in REQUIRED_TABLES {
            let Some(table) = self.tables.get(name) else {
                issues.push(ValidationIssue::new(
                    format!("tables.{name}"),
                    "required table is missing",
                ));
                continue;
            };
            let mut names = BTreeSet::new();
            for id in &table.record_ids {
                match self.objects.get(id) {
                    Some(record) => {
                        if record.kind != "table-record" && record.kind != "block-record" {
                            issues.push(ValidationIssue::new(
                                format!("tables.{name}.recordIds"),
                                format!("{id} is not a table record"),
                            ));
                        }
                        if let Some(record_name) = &record.name {
                            if !names.insert(record_name.to_ascii_uppercase()) {
                                issues.push(ValidationIssue::new(
                                    format!("tables.{name}.recordIds"),
                                    format!("duplicate record name: {record_name}"),
                                ));
                            }
                        }
                    }
                    None => issues.push(ValidationIssue::new(
                        format!("tables.{name}.recordIds"),
                        format!("missing table record: {id}"),
                    )),
                }
            }
            if let Some(current) = &table.current_id {
                if !table.record_ids.contains(current) {
                    issues.push(ValidationIssue::new(
                        format!("tables.{name}.currentId"),
                        "current record is not in the table",
                    ));
                }
            }
        }
    }

    fn validate_compound_attributes<'a>(
        &self,
        records: impl Iterator<Item = &'a CadObject>,
        issues: &mut Vec<ValidationIssue>,
    ) {
        for object in records {
            if !matches!(object.object_type.as_str(), "INSERT" | "ATTRIB" | "SEQEND") {
                continue;
            }
            let path = format!("objects.{}.payload", object.id);
            if object.kind == "entity" && object.object_type == "INSERT" {
                let ids = match object.payload.get("attributeIds") {
                    None | Some(CadValue::Null) => &[][..],
                    Some(CadValue::Array(ids)) => ids.as_slice(),
                    _ => {
                        issues.push(ValidationIssue::new(
                            format!("{path}.attributeIds"),
                            "INSERT attribute references must be unique ids",
                        ));
                        continue;
                    }
                };
                let mut seen = BTreeSet::new();
                for value in ids {
                    let Some(id) = value.as_str().filter(|id| !id.trim().is_empty()) else {
                        issues.push(ValidationIssue::new(
                            format!("{path}.attributeIds"),
                            "INSERT attribute references must be unique ids",
                        ));
                        continue;
                    };
                    if !seen.insert(id) {
                        issues.push(ValidationIssue::new(
                            format!("{path}.attributeIds"),
                            "INSERT attribute references must be unique ids",
                        ));
                    }
                    let valid = self
                        .objects
                        .get(id)
                        .map(|child| {
                            child.kind == "entity"
                                && child.object_type == "ATTRIB"
                                && child
                                    .payload
                                    .get("parentInsertId")
                                    .and_then(CadValue::as_str)
                                    == Some(object.id.as_str())
                                && child.owner_id == object.owner_id
                                && child.erased == object.erased
                        })
                        .unwrap_or(false);
                    if !valid {
                        issues.push(ValidationIssue::new(
                            format!("{path}.attributeIds"),
                            format!("invalid attached ATTRIB relationship: {id}"),
                        ));
                    }
                }
                let sequence = object
                    .payload
                    .get("sequenceEndId")
                    .filter(|value| **value != CadValue::Null);
                if !ids.is_empty() && sequence.is_none() {
                    issues.push(ValidationIssue::new(
                        format!("{path}.sequenceEndId"),
                        "attached ATTRIB sequence requires SEQEND",
                    ));
                }
                if let Some(sequence) = sequence {
                    let valid = sequence
                        .as_str()
                        .and_then(|id| self.objects.get(id))
                        .map(|end| {
                            end.kind == "custom"
                                && end.object_type == "SEQEND"
                                && end.owner_id.as_deref() == Some(object.id.as_str())
                                && end.erased == object.erased
                        })
                        .unwrap_or(false);
                    if !valid {
                        issues.push(ValidationIssue::new(
                            format!("{path}.sequenceEndId"),
                            "INSERT sequence end is missing or belongs to another insert",
                        ));
                    }
                }
            }
            if object.kind == "entity" && object.object_type == "ATTRIB" {
                if let Some(parent_id) = object
                    .payload
                    .get("parentInsertId")
                    .filter(|value| **value != CadValue::Null)
                {
                    let valid = parent_id
                        .as_str()
                        .and_then(|id| self.objects.get(id))
                        .map(|parent| {
                            parent.kind == "entity"
                                && parent.object_type == "INSERT"
                                && parent.owner_id == object.owner_id
                                && parent.erased == object.erased
                                && parent
                                    .payload
                                    .get("attributeIds")
                                    .and_then(CadValue::as_array)
                                    .map(|ids| {
                                        ids.iter()
                                            .filter(|id| id.as_str() == Some(object.id.as_str()))
                                            .count()
                                            == 1
                                    })
                                    .unwrap_or(false)
                        })
                        .unwrap_or(false);
                    if !valid {
                        issues.push(ValidationIssue::new(format!("{path}.parentInsertId"), "attached ATTRIB requires a unique reciprocal INSERT reference in the same space"));
                    }
                }
            }
            if object.object_type == "SEQEND" {
                let valid = object.kind == "custom"
                    && object
                        .owner_id
                        .as_ref()
                        .and_then(|id| self.objects.get(id))
                        .map(|parent| {
                            parent.kind == "entity"
                                && parent.object_type == "INSERT"
                                && parent
                                    .payload
                                    .get("sequenceEndId")
                                    .and_then(CadValue::as_str)
                                    == Some(object.id.as_str())
                                && parent.erased == object.erased
                        })
                        .unwrap_or(false);
                if !valid {
                    issues.push(ValidationIssue::new(
                        &path,
                        "SEQEND requires a reciprocal INSERT owner",
                    ));
                }
                if !matches!(
                    object
                        .payload
                        .get("dxfOwnerMode")
                        .and_then(CadValue::as_str),
                    Some("insert" | "space")
                ) {
                    issues.push(ValidationIssue::new(
                        format!("{path}.dxfOwnerMode"),
                        "SEQEND native owner mode must be insert or space",
                    ));
                }
                if let Some(layer) = object
                    .payload
                    .get("layerId")
                    .filter(|value| **value != CadValue::Null)
                {
                    let valid = layer
                        .as_str()
                        .map(|id| {
                            self.tables
                                .get("layers")
                                .map(|table| table.record_ids.iter().any(|record| record == id))
                                .unwrap_or(false)
                        })
                        .unwrap_or(false);
                    if !valid {
                        issues.push(ValidationIssue::new(
                            format!("{path}.layerId"),
                            "SEQEND layer is not registered",
                        ));
                    }
                }
            }
        }
    }

    fn validate_space_registry(&self, issues: &mut Vec<ValidationIssue>) {
        for id in
            std::iter::once(&self.spaces.model_space_id).chain(self.spaces.paper_space_ids.iter())
        {
            if self.objects.get(id).map(|object| object.kind.as_str()) != Some("block-record") {
                issues.push(ValidationIssue::new(
                    "spaces",
                    format!("space does not reference a block record: {id}"),
                ));
            }
        }
        for id in &self.spaces.layout_ids {
            if self.objects.get(id).map(|object| object.kind.as_str()) != Some("layout") {
                issues.push(ValidationIssue::new(
                    "spaces.layoutIds",
                    format!("layout is missing: {id}"),
                ));
            }
        }
        if !self
            .spaces
            .layout_ids
            .contains(&self.spaces.active_layout_id)
        {
            issues.push(ValidationIssue::new(
                "spaces.activeLayoutId",
                "active layout is not registered",
            ));
        }
        if self
            .objects
            .get(&self.named_objects_dictionary_id)
            .map(|object| object.kind.as_str())
            != Some("dictionary")
        {
            issues.push(ValidationIssue::new(
                "namedObjectsDictionaryId",
                "named objects dictionary is missing",
            ));
        }
    }

    fn validate_owned_entities(
        &self,
        object: &CadObject,
        ids: &[CadValue],
        issues: &mut Vec<ValidationIssue>,
    ) {
        for entity_id in ids.iter().filter_map(CadValue::as_str) {
            let valid = self
                .objects
                .get(entity_id)
                .map(|entity| {
                    entity.kind == "entity"
                        && entity.owner_id.as_deref() == Some(object.id.as_str())
                })
                .unwrap_or(false);
            if !valid {
                issues.push(ValidationIssue::new(
                    format!("objects.{}.payload.entityIds", object.id),
                    format!("invalid owned entity: {entity_id}"),
                ));
            }
        }
    }

    fn validate_space_records<'a>(
        &self,
        records: impl Iterator<Item = &'a CadObject>,
        issues: &mut Vec<ValidationIssue>,
    ) {
        for object in records {
            if !matches!(
                object.kind.as_str(),
                "block-record" | "layout" | "dictionary" | "group"
            ) {
                continue;
            }
            let path = format!("objects.{}.payload", object.id);
            if object.kind == "block-record" {
                let ids = object
                    .payload
                    .get("entityIds")
                    .and_then(CadValue::as_array)
                    .unwrap_or_default();
                self.validate_owned_entities(object, ids, issues);
            } else if object.kind == "layout" {
                match object
                    .payload
                    .get("blockRecordId")
                    .and_then(CadValue::as_str)
                    .and_then(|id| self.objects.get(id))
                {
                    Some(record) if record.kind == "block-record" => {}
                    _ => issues.push(ValidationIssue::new(
                        format!("{path}.blockRecordId"),
                        "layout block record is missing",
                    )),
                }
                for viewport_id in value_string_array(object.payload.get("viewportIds")) {
                    if self
                        .objects
                        .get(viewport_id)
                        .map(|viewport| viewport.object_type.as_str())
                        != Some("VIEWPORT")
                    {
                        issues.push(ValidationIssue::new(
                            format!("{path}.viewportIds"),
                            format!("invalid viewport: {viewport_id}"),
                        ));
                    }
                }
            } else if object.kind == "dictionary" {
                if let Some(entries) = object.payload.get("entries").and_then(CadValue::as_object) {
                    for referenced in entries
                        .values()
                        .flat_map(|value| value_string_array(Some(value)))
                    {
                        if !self.objects.contains_key(referenced) {
                            issues.push(ValidationIssue::new(
                                format!("{path}.entries"),
                                format!("dictionary target is missing: {referenced}"),
                            ));
                        }
                    }
                }
            } else if object.kind == "group" {
                for member_id in value_string_array(object.payload.get("memberIds")) {
                    if !self.objects.contains_key(member_id) {
                        issues.push(ValidationIssue::new(
                            format!("{path}.memberIds"),
                            format!("group member is missing: {member_id}"),
                        ));
                    }
                }
            }
        }
    }

    pub fn allocate_handle(&mut self) -> Result<String, CadModelError> {
        let header = self.header.as_object_mut().ok_or_else(|| {
            CadModelError::InvalidOperation("header must be an object".to_owned())
        })?;
        let next = header
            .get("handseed")
            .and_then(CadValue::as_str)
            .ok_or_else(|| {
                CadModelError::InvalidOperation("header.handseed is required".to_owned())
            })
            .and_then(|value| parse_handle(value).map_err(CadModelError::InvalidOperation))?;
        header.insert(
            "handseed".to_owned(),
            format!(
                "{:X}",
                next.checked_add(1)
                    .ok_or_else(|| CadModelError::InvalidOperation(
                        "CAD handle space is exhausted".to_owned()
                    ))?
            )
            .into(),
        );
        Ok(format!("{next:X}"))
    }

    pub fn fingerprint(&self) -> Result<String, CadModelError> {
        let mut hash = 0xcbf2_9ce4_8422_2325u64;
        self.write_canonical(true, |chunk| {
            for byte in chunk.as_bytes() {
                hash ^= u64::from(*byte);
                hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
            }
        })?;
        Ok(format!("{hash:016x}"))
    }

    /// Accepts a complete KJD candidate as the next authoritative revision.
    /// Clients may prepare edits outside Rust, but they cannot change document
    /// identity, rewrite history, skip revisions or commit an invalid graph.
    pub fn accept_candidate(
        &mut self,
        expected_revision: u64,
        candidate: CadDocument,
    ) -> Result<(), CadModelError> {
        self.check_successor(expected_revision, &candidate)?;
        candidate.validate()?;
        *self = candidate;
        Ok(())
    }

    fn check_successor(
        &self,
        expected_revision: u64,
        candidate: &CadDocument,
    ) -> Result<(), CadModelError> {
        if expected_revision != self.revision {
            return Err(CadModelError::RevisionConflict {
                expected: expected_revision,
                actual: self.revision,
            });
        }
        if candidate.document_id != self.document_id {
            return Err(CadModelError::InvalidOperation(
                "candidate documentId does not match the Rust session".to_owned(),
            ));
        }
        let next_revision = expected_revision.checked_add(1).ok_or_else(|| {
            CadModelError::InvalidOperation("document revision is exhausted".to_owned())
        })?;
        if candidate.revision != next_revision {
            return Err(CadModelError::InvalidOperation(format!(
                "candidate revision must be {next_revision}"
            )));
        }
        if candidate.revisions.len() != self.revisions.len() + 1
            || !candidate.revisions.starts_with(&self.revisions)
        {
            return Err(CadModelError::InvalidOperation(
                "candidate must append exactly one immutable history record".to_owned(),
            ));
        }
        let recorded_revision = candidate
            .revisions
            .last()
            .and_then(|record| record.get("revision"))
            .and_then(CadValue::as_u64);
        if recorded_revision != Some(next_revision) {
            return Err(CadModelError::InvalidOperation(
                "candidate history revision does not match document revision".to_owned(),
            ));
        }
        Ok(())
    }

    pub fn transact<R, F>(
        &mut self,
        expected_revision: u64,
        label: &str,
        at: &str,
        source: &str,
        work: F,
    ) -> Result<R, CadModelError>
    where
        F: FnOnce(&mut CadDraft<'_>) -> Result<R, CadModelError>,
    {
        if expected_revision != self.revision {
            return Err(CadModelError::RevisionConflict {
                expected: expected_revision,
                actual: self.revision,
            });
        }
        let mut candidate = self.clone();
        let (result, operations) = {
            let mut draft = CadDraft {
                document: &mut candidate,
                operations: Vec::new(),
            };
            let result = work(&mut draft)?;
            (result, draft.operations)
        };
        candidate.validate()?;
        candidate.revision = candidate.revision.checked_add(1).ok_or_else(|| {
            CadModelError::InvalidOperation("document revision is exhausted".to_owned())
        })?;
        if let Some(metadata) = candidate.metadata.as_object_mut() {
            metadata.insert("modifiedAt".to_owned(), at.into());
        }
        let fingerprint = candidate.fingerprint()?;
        let revision = CadValue::Object(BTreeMap::from([
            ("at".to_owned(), at.into()),
            ("fingerprint".to_owned(), fingerprint.into()),
            ("kind".to_owned(), "commit".into()),
            ("label".to_owned(), label.into()),
            ("operationCount".to_owned(), operations.len().into()),
            ("operations".to_owned(), CadValue::Array(operations)),
            ("revision".to_owned(), candidate.revision.into()),
            ("source".to_owned(), source.into()),
        ]));
        candidate.revisions.push(revision);
        candidate.validate()?;
        *self = candidate;
        Ok(result)
    }
}

pub struct CadDraft<'a> {
    document: &'a mut CadDocument,
    operations: Vec<CadValue>,
}

impl<'a> CadDraft<'a> {
    pub fn document(&self) -> &CadDocument {
        self.document
    }

    pub fn create_object(&mut self, mut object: CadObject) -> Result<(), CadModelError> {
        if self.document.objects.contains_key(&object.id) {
            return Err(CadModelError::DuplicateObject(object.id));
        }
        if object.handle.is_empty() {
            object.handle = self.document.allocate_handle()?;
        }
        if object.kind == "entity" && object.owner_id.is_none() {
            object.owner_id = Some(self.document.spaces.model_space_id.clone());
        }
        let id = object.id.clone();
        let owner_id = object.owner_id.clone();
        let kind = object.kind.clone();
        self.document.objects.insert(id.clone(), object);
        if kind == "entity" {
            let owner = owner_id
                .as_ref()
                .and_then(|owner_id| self.document.objects.get_mut(owner_id))
                .ok_or_else(|| CadModelError::MissingObject(owner_id.unwrap_or_default()))?;
            let payload = owner.payload.as_object_mut().ok_or_else(|| {
                CadModelError::InvalidOperation("block-record payload must be an object".to_owned())
            })?;
            let entity_ids = payload
                .entry("entityIds".to_owned())
                .or_insert_with(CadValue::array);
            let values = match entity_ids {
                CadValue::Array(values) => values,
                _ => {
                    return Err(CadModelError::InvalidOperation(
                        "block-record entityIds must be an array".to_owned(),
                    ))
                }
            };
            values.push(id.clone().into());
        }
        self.operations
            .push(operation("create-object", [("id", id.into())]));
        Ok(())
    }

    pub fn replace_payload(&mut self, id: &str, payload: CadValue) -> Result<(), CadModelError> {
        let object = self
            .document
            .objects
            .get_mut(id)
            .ok_or_else(|| CadModelError::MissingObject(id.to_owned()))?;
        object.payload = payload;
        self.operations
            .push(operation("replace-payload", [("id", id.into())]));
        Ok(())
    }

    pub fn set_erased(&mut self, id: &str, erased: bool) -> Result<(), CadModelError> {
        let object = self
            .document
            .objects
            .get_mut(id)
            .ok_or_else(|| CadModelError::MissingObject(id.to_owned()))?;
        object.erased = erased;
        self.operations.push(operation(
            "set-erased",
            [("id", id.into()), ("erased", erased.into())],
        ));
        Ok(())
    }

    pub fn put_resource(
        &mut self,
        family: &str,
        id: &str,
        value: CadValue,
    ) -> Result<(), CadModelError> {
        let resources = self.document.resources.as_object_mut().ok_or_else(|| {
            CadModelError::InvalidOperation("resources must be an object".to_owned())
        })?;
        let family_value = resources
            .entry(family.to_owned())
            .or_insert_with(CadValue::object);
        let entries = family_value.as_object_mut().ok_or_else(|| {
            CadModelError::InvalidOperation(format!("resource family {family} must be an object"))
        })?;
        entries.insert(id.to_owned(), value);
        self.operations.push(operation(
            "put-resource",
            [("family", family.into()), ("id", id.into())],
        ));
        Ok(())
    }

    pub fn put_opaque_payload(&mut self, id: &str, value: CadValue) -> Result<(), CadModelError> {
        let opaque = self
            .document
            .opaque_payloads
            .as_object_mut()
            .ok_or_else(|| {
                CadModelError::InvalidOperation("opaquePayloads must be an object".to_owned())
            })?;
        opaque.insert(id.to_owned(), value);
        self.operations
            .push(operation("put-opaque-payload", [("id", id.into())]));
        Ok(())
    }
}

fn operation<const N: usize>(kind: &str, values: [(&str, CadValue); N]) -> CadValue {
    let mut object = BTreeMap::from([("type".to_owned(), kind.into())]);
    object.extend(
        values
            .into_iter()
            .map(|(key, value)| (key.to_owned(), value)),
    );
    CadValue::Object(object)
}

fn string_array(values: &[String]) -> CadValue {
    CadValue::Array(values.iter().cloned().map(CadValue::String).collect())
}

fn value_string_array(value: Option<&CadValue>) -> Vec<&str> {
    value
        .and_then(CadValue::as_array)
        .map(|values| values.iter().filter_map(CadValue::as_str).collect())
        .unwrap_or_default()
}

fn validate_solid3d_payload(payload: &CadValue) -> Result<(), String> {
    if payload.get("kernelAuthority").and_then(CadValue::as_str) != Some("kjcore-rust-wasm") {
        return Err("SOLID3D kernelAuthority must be kjcore-rust-wasm".to_owned());
    }
    if payload.get("solidModelVersion").and_then(CadValue::as_u64) != Some(1) {
        return Err("SOLID3D solidModelVersion must be 1".to_owned());
    }
    let vertices = payload
        .get("vertices")
        .and_then(CadValue::as_array)
        .ok_or_else(|| "SOLID3D vertices must be an array".to_owned())?
        .iter()
        .enumerate()
        .map(|(index, row)| {
            let values = row
                .as_array()
                .ok_or_else(|| format!("SOLID3D vertices[{index}] must be an array"))?;
            if values.len() != 3 {
                return Err(format!(
                    "SOLID3D vertices[{index}] must contain three coordinates"
                ));
            }
            Ok(Point3::new(
                values[0]
                    .as_f64()
                    .ok_or_else(|| format!("SOLID3D vertices[{index}][0] must be finite"))?,
                values[1]
                    .as_f64()
                    .ok_or_else(|| format!("SOLID3D vertices[{index}][1] must be finite"))?,
                values[2]
                    .as_f64()
                    .ok_or_else(|| format!("SOLID3D vertices[{index}][2] must be finite"))?,
            ))
        })
        .collect::<Result<Vec<_>, String>>()?;
    let triangles = payload
        .get("triangles")
        .and_then(CadValue::as_array)
        .ok_or_else(|| "SOLID3D triangles must be an array".to_owned())?
        .iter()
        .enumerate()
        .map(|(index, row)| {
            let values = row
                .as_array()
                .ok_or_else(|| format!("SOLID3D triangles[{index}] must be an array"))?;
            if values.len() != 3 {
                return Err(format!(
                    "SOLID3D triangles[{index}] must contain three indices"
                ));
            }
            let mut triangle = [0u32; 3];
            for part in 0..3 {
                let value = values[part].as_u64().ok_or_else(|| {
                    format!("SOLID3D triangles[{index}][{part}] must be an unsigned integer")
                })?;
                triangle[part] = u32::try_from(value)
                    .map_err(|_| format!("SOLID3D triangles[{index}][{part}] exceeds u32"))?;
            }
            Ok(triangle)
        })
        .collect::<Result<Vec<_>, String>>()?;
    SolidMesh::from_indexed(vertices, triangles, "kjd-solid3d")
        .map(|_| ())
        .map_err(|error| error.to_string())
}

fn parse_handle(value: &str) -> Result<u64, String> {
    if value.is_empty() || !value.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err("CAD handle must be a non-empty hexadecimal string".to_owned());
    }
    u64::from_str_radix(value, 16).map_err(|_| "CAD handle exceeds the 64-bit KJD range".to_owned())
}

fn expect_object(value: CadValue, path: &str) -> Result<BTreeMap<String, CadValue>, CadModelError> {
    if let CadValue::Object(value) = value {
        Ok(value)
    } else {
        Err(json_shape(path, "object is required"))
    }
}

fn take_string(
    object: &mut BTreeMap<String, CadValue>,
    key: &str,
    path: &str,
) -> Result<String, CadModelError> {
    required_string(object.remove(key), key, path)
}

fn required_string(
    value: Option<CadValue>,
    key: &str,
    path: &str,
) -> Result<String, CadModelError> {
    match value {
        Some(CadValue::String(value)) => Ok(value),
        _ => Err(json_shape(&format!("{path}.{key}"), "string is required")),
    }
}

fn take_optional_string(
    object: &mut BTreeMap<String, CadValue>,
    key: &str,
    path: &str,
) -> Result<Option<String>, CadModelError> {
    optional_string(object.remove(key), key, path)
}

fn optional_string(
    value: Option<CadValue>,
    key: &str,
    path: &str,
) -> Result<Option<String>, CadModelError> {
    match value {
        Some(CadValue::String(value)) => Ok(Some(value)),
        Some(CadValue::Null) | None => Ok(None),
        _ => Err(json_shape(
            &format!("{path}.{key}"),
            "string or null is required",
        )),
    }
}

fn take_u64(
    object: &mut BTreeMap<String, CadValue>,
    key: &str,
    path: &str,
) -> Result<u64, CadModelError> {
    object
        .remove(key)
        .and_then(|value| value.as_u64())
        .ok_or_else(|| json_shape(&format!("{path}.{key}"), "non-negative integer is required"))
}

fn take_string_array(
    object: &mut BTreeMap<String, CadValue>,
    key: &str,
    path: &str,
) -> Result<Vec<String>, CadModelError> {
    match object.remove(key) {
        Some(CadValue::Array(values)) => values
            .into_iter()
            .map(|value| match value {
                CadValue::String(value) => Ok(value),
                _ => Err(json_shape(
                    &format!("{path}.{key}"),
                    "array must contain only strings",
                )),
            })
            .collect(),
        _ => Err(json_shape(&format!("{path}.{key}"), "array is required")),
    }
}

fn json_shape(path: &str, message: &str) -> CadModelError {
    CadModelError::Json {
        offset: 0,
        message: format!("{path}: {message}"),
    }
}

fn write_json(value: &CadValue, output: &mut String) -> Result<(), CadModelError> {
    match value {
        CadValue::Null => output.push_str("null"),
        CadValue::Bool(value) => output.push_str(if *value { "true" } else { "false" }),
        CadValue::Number(value) => {
            if !value.is_finite() {
                return Err(CadModelError::InvalidOperation(
                    "KJD cannot contain non-finite numbers".to_owned(),
                ));
            }
            if *value == 0.0 {
                output.push('0');
            } else {
                output.push_str(&value.to_string());
            }
        }
        CadValue::String(value) => write_json_string(value, output),
        CadValue::Array(values) => {
            output.push('[');
            for (index, value) in values.iter().enumerate() {
                if index > 0 {
                    output.push(',');
                }
                write_json(value, output)?;
            }
            output.push(']');
        }
        CadValue::Object(values) => {
            output.push('{');
            for (index, (key, value)) in values.iter().enumerate() {
                if index > 0 {
                    output.push(',');
                }
                write_json_string(key, output);
                output.push(':');
                write_json(value, output)?;
            }
            output.push('}');
        }
    }
    Ok(())
}

fn write_optional_string(value: Option<&str>, output: &mut String) {
    if let Some(value) = value {
        write_json_string(value, output);
    } else {
        output.push_str("null");
    }
}

fn write_json_string(value: &str, output: &mut String) {
    output.push('"');
    for character in value.chars() {
        match character {
            '"' => output.push_str("\\\""),
            '\\' => output.push_str("\\\\"),
            '\u{08}' => output.push_str("\\b"),
            '\u{0c}' => output.push_str("\\f"),
            '\n' => output.push_str("\\n"),
            '\r' => output.push_str("\\r"),
            '\t' => output.push_str("\\t"),
            value if value <= '\u{1f}' => output.push_str(&format!("\\u{:04x}", value as u32)),
            value => output.push(value),
        }
    }
    output.push('"');
}

struct JsonParser<'a> {
    source: &'a str,
    bytes: &'a [u8],
    offset: usize,
}

impl<'a> JsonParser<'a> {
    fn new(source: &'a str) -> Self {
        Self {
            source,
            bytes: source.as_bytes(),
            offset: 0,
        }
    }

    fn parse(mut self) -> Result<CadValue, CadModelError> {
        self.whitespace();
        let value = self.value()?;
        self.finish()?;
        Ok(value)
    }

    fn finish(&mut self) -> Result<(), CadModelError> {
        self.whitespace();
        if self.offset != self.bytes.len() {
            return self.error("trailing content");
        }
        Ok(())
    }

    fn value(&mut self) -> Result<CadValue, CadModelError> {
        match self.peek() {
            Some(b'n') => {
                self.literal(b"null")?;
                Ok(CadValue::Null)
            }
            Some(b't') => {
                self.literal(b"true")?;
                Ok(CadValue::Bool(true))
            }
            Some(b'f') => {
                self.literal(b"false")?;
                Ok(CadValue::Bool(false))
            }
            Some(b'"') => self.string().map(|s| CadValue::String(s.into_owned())),
            Some(b'[') => self.array(),
            Some(b'{') => self.object(),
            Some(b'-' | b'0'..=b'9') => self.number(),
            _ => self.error("expected a JSON value"),
        }
    }

    fn literal(&mut self, expected: &[u8]) -> Result<(), CadModelError> {
        if self.bytes.get(self.offset..self.offset + expected.len()) == Some(expected) {
            self.offset += expected.len();
            Ok(())
        } else {
            self.error("invalid literal")
        }
    }

    fn array(&mut self) -> Result<CadValue, CadModelError> {
        self.offset += 1;
        self.whitespace();
        let mut values = Vec::new();
        if self.consume(b']') {
            return Ok(CadValue::Array(values));
        }
        loop {
            self.whitespace();
            values.push(self.value()?);
            self.whitespace();
            if self.consume(b']') {
                break;
            }
            if !self.consume(b',') {
                return self.error("expected ',' or ']' in array");
            }
        }
        Ok(CadValue::Array(values))
    }

    fn object(&mut self) -> Result<CadValue, CadModelError> {
        let mut values = BTreeMap::new();
        self.object_entries(|parser, key| {
            if values.insert(key.into_owned(), parser.value()?).is_some() {
                return parser.error("duplicate object key");
            }
            Ok(())
        })?;
        Ok(CadValue::Object(values))
    }

    // Unescaped field names can be matched directly against the input bytes.
    // Each visitor is responsible for duplicate keys, including escaped aliases.
    fn object_entries(
        &mut self,
        mut visit: impl FnMut(&mut Self, Cow<'a, str>) -> Result<(), CadModelError>,
    ) -> Result<(), CadModelError> {
        if !self.consume(b'{') {
            return self.error("expected a JSON object");
        }
        self.whitespace();
        if self.consume(b'}') {
            return Ok(());
        }
        loop {
            self.whitespace();
            if self.peek() != Some(b'"') {
                return self.error("object key must be a string");
            }
            let key = self.string()?;
            self.whitespace();
            if !self.consume(b':') {
                return self.error("expected ':' after object key");
            }
            self.whitespace();
            visit(self, key)?;
            self.whitespace();
            if self.consume(b'}') {
                break;
            }
            if !self.consume(b',') {
                return self.error("expected ',' or '}' in object");
            }
        }
        Ok(())
    }

    fn string(&mut self) -> Result<Cow<'a, str>, CadModelError> {
        let start = self.offset;
        self.offset += 1;
        let mut output = String::new();
        let mut chunk_start = self.offset;
        loop {
            let Some(byte) = self.peek() else {
                return self.error("unterminated string");
            };
            match byte {
                b'"' => {
                    let tail = &self.source[chunk_start..self.offset];
                    self.offset += 1;
                    if chunk_start == start + 1 {
                        return Ok(Cow::Borrowed(tail));
                    }
                    output.push_str(tail);
                    return Ok(Cow::Owned(output));
                }
                b'\\' => {
                    output.push_str(&self.source[chunk_start..self.offset]);
                    self.offset += 1;
                    let escaped = self.next().ok_or_else(|| CadModelError::Json {
                        offset: self.offset,
                        message: "unterminated escape".to_owned(),
                    })?;
                    match escaped {
                        b'"' => output.push('"'),
                        b'\\' => output.push('\\'),
                        b'/' => output.push('/'),
                        b'b' => output.push('\u{08}'),
                        b'f' => output.push('\u{0c}'),
                        b'n' => output.push('\n'),
                        b'r' => output.push('\r'),
                        b't' => output.push('\t'),
                        b'u' => {
                            let first = self.hex_quad()?;
                            let code = if (0xd800..=0xdbff).contains(&first) {
                                if self.next() != Some(b'\\') || self.next() != Some(b'u') {
                                    return self.error(
                                        "high surrogate must be followed by a low surrogate",
                                    );
                                }
                                let second = self.hex_quad()?;
                                if !(0xdc00..=0xdfff).contains(&second) {
                                    return self.error("invalid low surrogate");
                                }
                                0x10000
                                    + ((u32::from(first) - 0xd800) << 10)
                                    + (u32::from(second) - 0xdc00)
                            } else if (0xdc00..=0xdfff).contains(&first) {
                                return self.error("unexpected low surrogate");
                            } else {
                                u32::from(first)
                            };
                            output.push(char::from_u32(code).ok_or_else(|| {
                                CadModelError::Json {
                                    offset: self.offset,
                                    message: "invalid unicode scalar".to_owned(),
                                }
                            })?);
                        }
                        _ => return self.error("unsupported string escape"),
                    }
                    chunk_start = self.offset;
                }
                0x00..=0x1f => return self.error("unescaped control character in string"),
                value if value < 0x80 => self.offset += 1,
                _ => {
                    let character = self.source[self.offset..].chars().next().ok_or_else(|| {
                        CadModelError::Json {
                            offset: start,
                            message: "invalid UTF-8".to_owned(),
                        }
                    })?;
                    self.offset += character.len_utf8();
                }
            }
        }
    }

    fn hex_quad(&mut self) -> Result<u16, CadModelError> {
        let start = self.offset;
        let end = start + 4;
        let digits = self
            .source
            .get(start..end)
            .ok_or_else(|| CadModelError::Json {
                offset: start,
                message: "incomplete unicode escape".to_owned(),
            })?;
        if !digits.bytes().all(|byte| byte.is_ascii_hexdigit()) {
            return self.error("invalid unicode escape");
        }
        self.offset = end;
        u16::from_str_radix(digits, 16).map_err(|_| CadModelError::Json {
            offset: start,
            message: "invalid unicode escape".to_owned(),
        })
    }

    fn number(&mut self) -> Result<CadValue, CadModelError> {
        let start = self.offset;
        self.consume(b'-');
        match self.peek() {
            Some(b'0') => {
                self.offset += 1;
                if matches!(self.peek(), Some(b'0'..=b'9')) {
                    return self.error("leading zero in number");
                }
            }
            Some(b'1'..=b'9') => {
                while matches!(self.peek(), Some(b'0'..=b'9')) {
                    self.offset += 1;
                }
            }
            _ => return self.error("invalid number"),
        }
        if self.consume(b'.') {
            if !matches!(self.peek(), Some(b'0'..=b'9')) {
                return self.error("fraction requires digits");
            }
            while matches!(self.peek(), Some(b'0'..=b'9')) {
                self.offset += 1;
            }
        }
        if matches!(self.peek(), Some(b'e' | b'E')) {
            self.offset += 1;
            if matches!(self.peek(), Some(b'+' | b'-')) {
                self.offset += 1;
            }
            if !matches!(self.peek(), Some(b'0'..=b'9')) {
                return self.error("exponent requires digits");
            }
            while matches!(self.peek(), Some(b'0'..=b'9')) {
                self.offset += 1;
            }
        }
        let value = self.source[start..self.offset]
            .parse::<f64>()
            .map_err(|_| CadModelError::Json {
                offset: start,
                message: "invalid number".to_owned(),
            })?;
        if !value.is_finite() {
            return self.error("number is outside the finite f64 range");
        }
        Ok(CadValue::Number(value))
    }

    fn whitespace(&mut self) {
        while matches!(self.peek(), Some(b' ' | b'\n' | b'\r' | b'\t')) {
            self.offset += 1;
        }
    }
    fn peek(&self) -> Option<u8> {
        self.bytes.get(self.offset).copied()
    }
    fn next(&mut self) -> Option<u8> {
        let value = self.peek()?;
        self.offset += 1;
        Some(value)
    }
    fn consume(&mut self, expected: u8) -> bool {
        if self.peek() == Some(expected) {
            self.offset += 1;
            true
        } else {
            false
        }
    }
    fn error<T>(&self, message: &str) -> Result<T, CadModelError> {
        Err(CadModelError::Json {
            offset: self.offset,
            message: message.to_owned(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> String {
        r#"{
          "schema":"com.kanjie.kjdraw.document","schemaVersion":1,"documentId":"drawing-1","revision":0,
          "header":{"handseed":"9","units":"millimeter"},
          "tables":{
            "layers":{"recordIds":["layer:0"],"currentId":"layer:0"},
            "linetypes":{"recordIds":["linetype:continuous"],"currentId":"linetype:continuous"},
            "textStyles":{"recordIds":[],"currentId":null},"dimensionStyles":{"recordIds":[],"currentId":null},
            "ucs":{"recordIds":[],"currentId":null},"views":{"recordIds":[],"currentId":null},
            "blockRecords":{"recordIds":["block:model","block:paper"],"currentId":"block:model"}
          },
          "spaces":{"modelSpaceId":"block:model","paperSpaceIds":["block:paper"],"layoutIds":["layout:model","layout:paper"],"activeLayoutId":"layout:model"},
          "namedObjectsDictionaryId":"dict:nod",
          "objects":{
            "dict:nod":{"id":"dict:nod","handle":"1","kind":"dictionary","type":"DICTIONARY","ownerId":null,"name":"NAMED_OBJECTS","payload":{"entries":{"ACAD_LAYOUT":["layout:model","layout:paper"]}},"extension":{},"erased":false,"source":null},
            "linetype:continuous":{"id":"linetype:continuous","handle":"2","kind":"table-record","type":"LINETYPE","ownerId":null,"name":"CONTINUOUS","payload":{},"extension":{},"erased":false,"source":null},
            "layer:0":{"id":"layer:0","handle":"3","kind":"table-record","type":"LAYER","ownerId":null,"name":"0","payload":{},"extension":{},"erased":false,"source":null},
            "block:model":{"id":"block:model","handle":"4","kind":"block-record","type":"BLOCK_RECORD","ownerId":null,"name":"*MODEL_SPACE","payload":{"entityIds":[]},"extension":{},"erased":false,"source":null},
            "block:paper":{"id":"block:paper","handle":"5","kind":"block-record","type":"BLOCK_RECORD","ownerId":null,"name":"*PAPER_SPACE","payload":{"entityIds":[]},"extension":{},"erased":false,"source":null},
            "layout:model":{"id":"layout:model","handle":"6","kind":"layout","type":"LAYOUT","ownerId":"dict:nod","name":"Model","payload":{"blockRecordId":"block:model","viewportIds":[]},"extension":{},"erased":false,"source":null},
            "layout:paper":{"id":"layout:paper","handle":"7","kind":"layout","type":"LAYOUT","ownerId":"dict:nod","name":"Layout1","payload":{"blockRecordId":"block:paper","viewportIds":[]},"extension":{},"erased":false,"source":null}
          },
          "resources":{},"opaquePayloads":{"dwg:future":{"className":"AcDbFutureObject","bytes":"010203"}},"revisions":[],"metadata":{"title":"中文工程","modifiedAt":"2026-08-22T00:00:00Z"}
        }"#.to_owned()
    }

    #[test]
    fn batch_import_defers_references_but_validates_the_finished_graph() {
        let doc = attached_fixture("insert", true);
        let mut envelope = expect_object(doc.to_value(), "test").unwrap();
        envelope.remove("objects");
        let metadata = CadValue::Object(envelope).to_json().unwrap();
        let batches: Vec<String> = doc
            .objects
            .iter()
            .map(|(id, obj)| {
                CadValue::Object(BTreeMap::from([(id.clone(), obj.to_value())]))
                    .to_json()
                    .unwrap()
            })
            .collect();
        let mut stage = CadDocumentImport::begin(&metadata, batches.len()).unwrap();
        for batch in batches.iter().rev() {
            stage.append(batch).unwrap();
        }
        assert_eq!(stage.finish().unwrap(), doc);
        let mut partial = CadDocumentImport::begin(&metadata, 1).unwrap();
        partial.append(&batches[0]).unwrap();
        assert!(matches!(
            partial.finish(),
            Err(CadModelError::InvalidDocument(_))
        ));
        let mut duplicate = CadDocumentImport::begin(&metadata, 2).unwrap();
        duplicate.append(&batches[0]).unwrap();
        assert!(matches!(
            duplicate.append(&batches[0]),
            Err(CadModelError::DuplicateObject(_))
        ));
        assert!(duplicate.finish().is_err());
    }

    #[test]
    fn delta_rolls_back_header_metadata_objects_and_history_on_broken_attribute() {
        let mut doc = attached_fixture("insert", true);
        let original = doc.clone();
        let mut delta = CadValue::Object(BTreeMap::from([
            ("documentId".into(), doc.document_id.clone().into()),
            ("revision".into(), (doc.revision + 1).into()),
            (
                "record".into(),
                CadValue::Object(BTreeMap::from([(
                    "revision".into(),
                    (doc.revision + 1).into(),
                )])),
            ),
            ("header".into(), doc.header.clone()),
            ("metadata".into(), CadValue::object()),
            (
                "objects".into(),
                CadValue::Object(BTreeMap::from([("attribute-a".into(), CadValue::Null)])),
            ),
        ]));
        let rev = doc.revision;
        assert!(matches!(
            doc.commit_object_delta(rev, &delta.to_json().unwrap()),
            Err(CadModelError::InvalidDocument(_))
        ));
        assert_eq!(doc, original);
        delta
            .as_object_mut()
            .unwrap()
            .insert("objects".into(), CadValue::object());
        let input = delta.to_json().unwrap();
        doc.commit_object_delta(rev, &input).unwrap();
        assert_eq!(doc.revisions.len(), original.revisions.len() + 1);
        assert_eq!(doc.metadata, CadValue::object());
        let committed = doc.clone();
        assert!(matches!(
            doc.commit_object_delta(rev, &input),
            Err(CadModelError::RevisionConflict { .. })
        ));
        assert_eq!(doc, committed);
    }

    #[test]
    fn canonical_stream_preserves_sorted_extensions_escapes_pages_and_fingerprint() {
        let mut doc = CadDocument::from_kjd_json(&fixture()).unwrap();
        doc.extra.insert("before".into(), "a".into());
        doc.extra.insert("zz-after".into(), "b".into());
        doc.transact(0, "stream", "later", "test", |draft| {
            for i in 0..640 {
                let mut entity = CadObject::new(format!("edge-{i}"), "entity", "LINE");
                entity.name = Some("图纸\"\n\\\t\u{01}".into());
                entity.erased = i % 2 == 0;
                entity.payload = CadValue::parse_json(r#"{"start":[-0.0,0.25],"end":[1e-6,4]}"#)?;
                if i % 10 == 0 {
                    entity.extra.insert("a-future".into(), true.into());
                    entity.extra.insert("z-future".into(), "新".into());
                }
                draft.create_object(entity)?;
            }
            Ok(())
        })
        .unwrap();
        let mut original = doc.to_value();
        assert_eq!(doc.to_kjd_json().unwrap(), original.to_json().unwrap());
        let root = original.as_object_mut().unwrap();
        root.insert("revision".into(), 0u64.into());
        root.insert("revisions".into(), CadValue::array());
        root.get_mut("metadata")
            .unwrap()
            .as_object_mut()
            .unwrap()
            .insert("modifiedAt".into(), CadValue::Null);
        let hash = original
            .to_json()
            .unwrap()
            .bytes()
            .fold(0xcbf2_9ce4_8422_2325u64, |h, b| {
                (h ^ u64::from(b)).wrapping_mul(0x0000_0100_0000_01b3)
            });
        assert_eq!(doc.fingerprint().unwrap(), format!("{hash:016x}"));
        let first = CadValue::parse_json(&doc.export_page("null").unwrap()).unwrap();
        assert_eq!(
            first.get("metadata"),
            Some(&CadValue::Object(doc.envelope()))
        );
        let mut records = first.get("records").unwrap().as_array().unwrap().to_vec();
        assert_eq!(records.len(), 512);
        let cursor = records
            .last()
            .unwrap()
            .get("id")
            .unwrap()
            .to_json()
            .unwrap();
        let second = CadValue::parse_json(&doc.export_page(&cursor).unwrap()).unwrap();
        assert!(second.get("metadata").is_none());
        records.extend_from_slice(second.get("records").unwrap().as_array().unwrap());
        assert_eq!(
            records,
            doc.objects
                .values()
                .map(CadObject::to_value)
                .collect::<Vec<_>>()
        );
    }

    fn line_document() -> CadDocument {
        let mut doc = CadDocument::from_kjd_json(&fixture()).unwrap();
        doc.transact(0, "line", "now", "test", |draft| {
            let mut line = CadObject::new("edge", "entity", "LINE");
            line.payload =
                CadValue::parse_json(r#"{"layerId":"layer:0","start":[0,0],"end":[1,1]}"#)?;
            draft.create_object(line)
        })
        .unwrap();
        doc
    }

    fn line_delta(doc: &CadDocument, y: u64) -> CadValue {
        let mut line = doc.objects["edge"].clone();
        line.payload
            .as_object_mut()
            .unwrap()
            .insert("end".into(), CadValue::Array(vec![1u64.into(), y.into()]));
        let next = doc.revision + 1;
        CadValue::Object(BTreeMap::from([
            ("documentId".into(), doc.document_id.clone().into()),
            ("revision".into(), next.into()),
            (
                "record".into(),
                CadValue::Object(BTreeMap::from([("revision".into(), next.into())])),
            ),
            ("metadata".into(), doc.metadata.clone()),
            (
                "objects".into(),
                CadValue::Object(BTreeMap::from([("edge".into(), line.to_value())])),
            ),
        ]))
    }

    #[test]
    fn validated_session_matches_full_validation_across_moves_undo_redo_and_history() {
        let mut full = line_document();
        let mut session = CadDocumentSession::from_kjd_json(&full.to_kjd_json().unwrap()).unwrap();
        let original = session.fingerprint().unwrap();
        for step in 0..96 {
            let input = line_delta(&full, if step % 2 == 0 { 7 } else { 1 })
                .to_json()
                .unwrap();
            let rev = full.revision;
            assert_eq!(
                session.commit_object_delta(rev, &input).unwrap(),
                full.commit_object_delta(rev, &input).unwrap()
            );
            assert_eq!(session.document(), &full);
            assert_eq!(session.fingerprint().unwrap(), full.fingerprint().unwrap());
            assert_eq!(session.fingerprint().unwrap() == original, step % 2 == 1);
        }
        assert_eq!(
            session.serialize().unwrap(),
            full.to_value().to_json().unwrap()
        );
        assert_eq!(session.document().revisions.len(), 97);

        let mut next = full.clone();
        next.commit_object_delta(full.revision, &line_delta(&full, 4).to_json().unwrap())
            .unwrap();
        let valid = CadDocumentSession::from_kjd_json(&next.to_kjd_json().unwrap()).unwrap();
        next.revisions[0] = CadValue::Null;
        let rewritten = CadDocumentSession::from_kjd_json(&next.to_kjd_json().unwrap()).unwrap();
        assert!(session.accept_candidate(full.revision, rewritten).is_err());
        assert_eq!(session.fingerprint().unwrap(), original);
        session.accept_candidate(full.revision, valid).unwrap();
        assert_ne!(session.fingerprint().unwrap(), original);
    }

    #[test]
    fn graph_changes_cannot_bypass_validation_or_poison_cached_fingerprint() {
        let doc = line_document();
        let mut session = CadDocumentSession::from_kjd_json(&doc.to_kjd_json().unwrap()).unwrap();
        let hash = session.fingerprint().unwrap();
        for (key, value) in [
            ("ownerId", "edge".into()),
            ("ownerId", "missing".into()),
            ("ownerId", "block:paper".into()),
            ("handle", "1".into()),
            ("kind", "group".into()),
            ("type", "SOLID3D".into()),
            (
                "payload",
                CadValue::parse_json(r#"{"layerId":"unknown"}"#).unwrap(),
            ),
            (
                "header",
                CadValue::parse_json(r#"{"handseed":"1"}"#).unwrap(),
            ),
            ("metadata", CadValue::Null),
        ] {
            let mut input = line_delta(&doc, 5);
            let mut target = input.as_object_mut().unwrap();
            if key != "header" && key != "metadata" {
                target = target
                    .get_mut("objects")
                    .unwrap()
                    .as_object_mut()
                    .unwrap()
                    .get_mut("edge")
                    .unwrap()
                    .as_object_mut()
                    .unwrap();
            }
            target.insert(key.into(), value);
            let json = input.to_json().unwrap();
            let expected = doc
                .clone()
                .commit_object_delta(doc.revision, &json)
                .unwrap_err();
            assert_eq!(
                session
                    .commit_object_delta(doc.revision, &json)
                    .unwrap_err(),
                expected
            );
            assert_eq!(session.document(), &doc);
            assert_eq!(session.fingerprint().unwrap(), hash);
        }
        let mut untrusted = doc.clone();
        untrusted.objects.get_mut("layer:0").unwrap().handle = "1".into();
        let change = line_delta(&doc, 3).to_json().unwrap();
        assert!(untrusted
            .commit_object_delta(doc.revision, &change)
            .is_err());
        assert_eq!(untrusted.revision, doc.revision);
    }

    #[test]
    fn object_batch_parser_preserves_escaped_names_defaults_unknowns_and_unique_keys() {
        let doc = line_document();
        let data = CadValue::Object(doc.envelope()).to_json().unwrap();
        let mut values = expect_object(doc.to_value(), "document").unwrap();
        let objects = values.remove("objects").unwrap().to_json().unwrap();
        let escaped = objects
            .replace("\"id\":", "\"\\u0069d\":")
            .replace(
                "\"edge\":{",
                "\"ed\\u0067e\":{\"opaque\":\"中文\\uD83E\\uDDED\",",
            )
            .replace("\"type\":\"LINE\"", "\"type\":\"line\"");
        let mut stage = CadDocumentImport::begin(&data, doc.objects.len()).unwrap();
        stage.append(&escaped).unwrap();
        let staged = stage.finish().unwrap();
        assert_eq!(
            staged.objects["edge"].extra["opaque"],
            CadValue::from("中文🧭")
        );
        assert_eq!(staged.objects["edge"].object_type, "LINE");
        for input in [
            r#"{"a":{"id":"a","\u0069d":"a","type":"LINE","handle":"A","kind":"entity"}}"#,
            r#"{"a":{"id":"a","type":"LINE","handle":"A","kind":"entity","extra":null,"extra":1}}"#,
            r#"{"a":{"id":"a","type":"LINE","handle":"A","kind":"entity","payload":{"k":1,"k":2}}}"#,
            r#"{"a":{"id":"a","type":"LINE","handle":"A","kind":"entity"},"\u0061":{}}"#,
            r#"{"a":{"id":"a","type":"LINE","handle":"A","kind":"entity"}} junk"#,
            r#"{"a":{"id":"a","type":"LINE","handle":"A","kind":"entity","erased":0}}"#,
        ] {
            let mut stage = CadDocumentImport::begin(&data, 2).unwrap();
            assert!(
                matches!(stage.append(input), Err(CadModelError::Json { .. })),
                "{input}"
            );
            assert!(stage.finish().is_err());
        }
    }

    fn staged(doc: &CadDocument) -> CadDocumentImport {
        let mut stage = CadDocumentImport::begin(
            &CadValue::Object(doc.envelope()).to_json().unwrap(),
            doc.objects.len(),
        )
        .unwrap();
        for (key, value) in doc.objects.iter().rev() {
            let row = CadValue::Object(BTreeMap::from([(key.clone(), value.to_value())]));
            stage.append(&row.to_json().unwrap()).unwrap();
        }
        stage
    }

    #[test]
    fn validation_slices_seal_import_resume_within_block_and_support_sync_completion() {
        let mut doc = line_document();
        attribute_field(
            &mut doc,
            "block:model",
            "entityIds",
            CadValue::Array(vec!["edge".into(); 2050]),
        );
        doc.validate().unwrap();
        for budget in [1, 11, 512, 2048] {
            let mut stage = staged(&doc);
            let mut calls = 1;
            while !stage.validate_step(budget).unwrap() {
                calls += 1;
                assert!(calls <= 2050 + doc.objects.len());
            }
            assert_eq!(calls, (2050 + doc.objects.len()).div_ceil(budget));
            assert!(stage.validate_step(budget).unwrap());
            assert_eq!(stage.finish().unwrap(), doc);
        }
        let mut partial = staged(&doc);
        assert!(!partial.validate_step(2).unwrap());
        assert_eq!(partial.finish().unwrap(), doc);
        let mut sealed = staged(&doc);
        assert!(!sealed.validate_step(2).unwrap());
        assert!(sealed.append("{}").is_err());
        assert!(sealed.finish().is_err());
        let mut failed = staged(&doc);
        assert!(failed.validate_step(0).is_err());
        assert!(failed.finish().is_err());
    }

    #[test]
    fn partial_validation_never_publishes_bad_cross_page_references_or_handles() {
        let mut invalid = Vec::new();
        let mut edge = line_document();
        let mut ids = vec![CadValue::from("edge"); 2050];
        ids.push("missing".into());
        attribute_field(&mut edge, "block:model", "entityIds", CadValue::Array(ids));
        invalid.push(edge);
        let mut attached = attached_fixture("insert", true);
        attribute_field(
            &mut attached,
            "attribute-b",
            "parentInsertId",
            "missing".into(),
        );
        invalid.push(attached);
        let mut layout = line_document();
        attribute_field(
            &mut layout,
            "layout:model",
            "blockRecordId",
            "missing".into(),
        );
        invalid.push(layout);
        let mut handles = line_document();
        handles
            .objects
            .get_mut("linetype:continuous")
            .unwrap()
            .handle = "1".into();
        invalid.push(handles);
        let mut cycle = line_document();
        cycle.objects.get_mut("block:model").unwrap().owner_id = Some("edge".into());
        invalid.push(cycle);
        let mut seed = line_document();
        seed.header
            .as_object_mut()
            .unwrap()
            .insert("handseed".into(), "1".into());
        invalid.push(seed);
        for doc in invalid {
            assert!(doc.validate().is_err());
            for budget in [1, 37, 2048] {
                let mut stage = staged(&doc);
                let mut result = stage.validate_step(budget);
                while result == Ok(false) {
                    result = stage.validate_step(budget);
                }
                assert!(matches!(result, Err(CadModelError::InvalidDocument(_))));
                assert!(stage.finish().is_err());
            }
            let mut partial = staged(&doc);
            let _ = partial.validate_step(1);
            assert!(partial.finish().is_err());
        }
    }

    #[test]
    fn parses_validates_and_deterministically_reopens_kjd() {
        let document = CadDocument::from_kjd_json(&fixture()).unwrap();
        assert_eq!(document.document_id, "drawing-1");
        let written = document.to_kjd_json().unwrap();
        let reopened = CadDocument::from_kjd_json(&written).unwrap();
        assert_eq!(reopened, document);
        assert!(written.contains("中文工程"));
        assert!(written.contains("AcDbFutureObject"));
    }

    fn attached_fixture(owner_mode: &str, with_attributes: bool) -> CadDocument {
        let mut document = CadDocument::from_kjd_json(&fixture()).unwrap();
        let mut insert = CadObject::new("insert", "entity", "INSERT");
        insert.owner_id = Some("block:model".into());
        insert.payload = CadValue::Object(BTreeMap::from([
            ("blockRecordId".into(), "block:paper".into()),
            (
                "attributeIds".into(),
                CadValue::Array(if with_attributes {
                    vec!["attribute-b".into(), "attribute-a".into()]
                } else {
                    vec![]
                }),
            ),
            ("sequenceEndId".into(), "end".into()),
        ]));
        let mut end = CadObject::new("end", "custom", "SEQEND");
        end.owner_id = Some("insert".into());
        end.payload = CadValue::Object(BTreeMap::from([
            ("dxfOwnerMode".into(), owner_mode.into()),
            ("layerId".into(), "layer:0".into()),
            ("futureNativeData".into(), "retained opaque metadata".into()),
        ]));
        document
            .transact(
                0,
                "Create native attribute sequence",
                "2026-09-11T00:00:00Z",
                "test",
                |draft| {
                    draft.create_object(insert)?;
                    if with_attributes {
                        for id in ["attribute-a", "attribute-b"] {
                            let mut attribute = CadObject::new(id, "entity", "ATTRIB");
                            attribute.owner_id = Some("block:model".into());
                            attribute.payload = CadValue::Object(BTreeMap::from([
                                ("parentInsertId".into(), "insert".into()),
                                ("tag".into(), id.into()),
                                ("text".into(), "Native owner-space text".into()),
                                ("layerId".into(), "layer:0".into()),
                            ]));
                            draft.create_object(attribute)?;
                        }
                    }
                    draft.create_object(end)
                },
            )
            .unwrap();
        document
    }

    fn attribute_field(document: &mut CadDocument, id: &str, key: &str, value: CadValue) {
        document
            .objects
            .get_mut(id)
            .unwrap()
            .payload
            .as_object_mut()
            .unwrap()
            .insert(key.into(), value);
    }

    #[test]
    fn compound_attributes_reopen_preserves_order_owner_modes_and_custom_sequence_metadata() {
        for mode in ["insert", "space"] {
            for with_attributes in [false, true] {
                let mut document = attached_fixture(mode, with_attributes);
                let original = document.clone();
                assert_eq!(
                    CadDocument::from_kjd_json(&document.to_kjd_json().unwrap()).unwrap(),
                    original
                );
                assert_eq!(document.objects["end"].kind, "custom");
                assert_eq!(document.objects["end"].owner_id.as_deref(), Some("insert"));
                if with_attributes {
                    assert_eq!(
                        value_string_array(document.objects["insert"].payload.get("attributeIds")),
                        vec!["attribute-b", "attribute-a"]
                    );
                    assert_eq!(
                        document.objects["attribute-a"].owner_id.as_deref(),
                        Some("block:model")
                    );
                }
                for id in ["insert", "end", "attribute-a", "attribute-b"] {
                    if let Some(object) = document.objects.get_mut(id) {
                        object.erased = true;
                    }
                }
                assert!(
                    document.validate().is_ok(),
                    "coherently erased compound graph remains valid"
                );
                assert_eq!(
                    CadDocument::from_kjd_json(&document.to_kjd_json().unwrap()).unwrap(),
                    document
                );
            }
        }
    }

    #[test]
    fn compound_attributes_reject_broken_links_types_spaces_lifecycle_and_sequence_resources() {
        let mutations: Vec<(&str, fn(&mut CadDocument))> = vec![
            ("duplicate attribute", |d| {
                attribute_field(
                    d,
                    "insert",
                    "attributeIds",
                    CadValue::Array(vec!["attribute-a".into(), "attribute-a".into()]),
                )
            }),
            ("non-string attribute", |d| {
                attribute_field(
                    d,
                    "insert",
                    "attributeIds",
                    CadValue::Array(vec![1u64.into()]),
                )
            }),
            ("non-array attributes", |d| {
                attribute_field(d, "insert", "attributeIds", "attribute-a".into())
            }),
            ("missing attribute", |d| {
                attribute_field(
                    d,
                    "insert",
                    "attributeIds",
                    CadValue::Array(vec!["missing".into()]),
                )
            }),
            ("wrong attribute type", |d| {
                d.objects.get_mut("attribute-a").unwrap().object_type = "TEXT".into()
            }),
            ("wrong parent", |d| {
                attribute_field(d, "attribute-a", "parentInsertId", "end".into())
            }),
            ("non-string parent", |d| {
                attribute_field(d, "attribute-a", "parentInsertId", 7u64.into())
            }),
            ("missing reciprocal attribute", |d| {
                attribute_field(
                    d,
                    "insert",
                    "attributeIds",
                    CadValue::Array(vec!["attribute-b".into()]),
                )
            }),
            ("cross-space attribute", |d| {
                d.objects.get_mut("attribute-a").unwrap().owner_id = Some("block:paper".into())
            }),
            ("native parent used as KJD owner", |d| {
                d.objects.get_mut("attribute-a").unwrap().owner_id = Some("insert".into())
            }),
            ("erased attribute mismatch", |d| {
                d.objects.get_mut("attribute-a").unwrap().erased = true
            }),
            ("missing sequence", |d| {
                attribute_field(d, "insert", "sequenceEndId", CadValue::Null)
            }),
            ("missing sequence object", |d| {
                attribute_field(d, "insert", "sequenceEndId", "missing".into())
            }),
            ("wrong sequence reference type", |d| {
                attribute_field(d, "insert", "sequenceEndId", 3u64.into())
            }),
            ("wrong sequence kind", |d| {
                d.objects.get_mut("end").unwrap().kind = "entity".into()
            }),
            ("wrong sequence owner", |d| {
                d.objects.get_mut("end").unwrap().owner_id = Some("block:model".into())
            }),
            ("wrong sequence type", |d| {
                d.objects.get_mut("end").unwrap().object_type = "CUSTOM".into()
            }),
            ("erased sequence mismatch", |d| {
                d.objects.get_mut("end").unwrap().erased = true
            }),
            ("invalid native owner mode", |d| {
                attribute_field(d, "end", "dxfOwnerMode", "other".into())
            }),
            ("missing native owner mode", |d| {
                attribute_field(d, "end", "dxfOwnerMode", CadValue::Null)
            }),
            ("unregistered sequence layer", |d| {
                attribute_field(d, "end", "layerId", "not-a-layer".into())
            }),
            ("non-string sequence layer", |d| {
                attribute_field(d, "end", "layerId", 3u64.into())
            }),
        ];
        for (name, mutate) in mutations {
            let mut document = attached_fixture("insert", true);
            mutate(&mut document);
            assert!(document.validate().is_err(), "{name}");
            // Exercise the external JSON entry point, not just an in-memory helper.
            let json = document.to_value().to_json().unwrap();
            assert!(
                CadDocument::from_kjd_json(&json).is_err(),
                "parser accepted {name}"
            );
        }
    }

    #[test]
    fn compound_invalid_transaction_preserves_history_handles_and_original_graph() {
        let mut document = attached_fixture("space", true);
        let before = document.clone();
        assert!(document
            .transact(
                document.revision,
                "Break compound relationship",
                "2026-09-11T01:00:00Z",
                "test",
                |draft| { draft.set_erased("attribute-a", true) }
            )
            .is_err());
        assert_eq!(document, before);
    }

    #[test]
    fn transaction_commits_once_and_keeps_proxy_payloads() {
        let mut document = CadDocument::from_kjd_json(&fixture()).unwrap();
        let before_opaque = document.opaque_payloads.clone();
        let mut line = CadObject::new("entity:line-1", "entity", "LINE");
        line.owner_id = Some("block:model".to_owned());
        line.payload = CadValue::Object(BTreeMap::from([
            ("contractVersion".to_owned(), 1u64.into()),
            ("layerId".to_owned(), "layer:0".into()),
        ]));
        document
            .transact(0, "Create line", "2026-08-22T01:00:00Z", "sdk", |draft| {
                draft.create_object(line)
            })
            .unwrap();
        assert_eq!(document.revision, 1);
        assert_eq!(document.revisions.len(), 1);
        assert_eq!(document.opaque_payloads, before_opaque);
        assert_eq!(document.objects["entity:line-1"].handle, "9");
        assert_eq!(
            value_string_array(document.objects["block:model"].payload.get("entityIds")),
            vec!["entity:line-1"]
        );
    }

    #[test]
    fn invalid_transaction_rolls_back_without_consuming_handle() {
        let mut document = CadDocument::from_kjd_json(&fixture()).unwrap();
        let before = document.clone();
        let mut line = CadObject::new("entity:bad", "entity", "LINE");
        line.owner_id = Some("missing".to_owned());
        assert!(document
            .transact(0, "Bad", "2026-08-22T01:00:00Z", "sdk", |draft| draft
                .create_object(line))
            .is_err());
        assert_eq!(document, before);
        assert_eq!(document.allocate_handle().unwrap(), "9");
    }

    #[test]
    fn stale_revision_is_rejected_before_work_runs() {
        let mut document = CadDocument::from_kjd_json(&fixture()).unwrap();
        let result = document.transact(7, "Stale", "2026-08-22T01:00:00Z", "sdk", |_| Ok(()));
        assert_eq!(
            result,
            Err(CadModelError::RevisionConflict {
                expected: 7,
                actual: 0
            })
        );
    }

    #[test]
    fn parser_rejects_duplicate_keys_and_non_finite_numbers() {
        assert!(CadValue::parse_json(r#"{"a":1,"a":2}"#).is_err());
        assert!(CadValue::parse_json("1e9999").is_err());
    }
}
