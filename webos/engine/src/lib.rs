use std::collections::BTreeMap;

use cuepool_core::showfile::FILE_FORMAT_VERSION;
use cuepool_core::{Cue, CueBase, ShowFile, Timespan, TriggerMode, parse_show_file};
use serde::{Deserialize, Serialize};
use serde_json::value::{RawValue, to_raw_value};
use wasm_bindgen::prelude::*;

type Object = BTreeMap<String, Box<RawValue>>;
type Result<T> = std::result::Result<T, String>;
const MAX_BYTES: usize = 2 * 1024 * 1024;
const MAX_CUES: usize = 4000;

fn json<T>(value: serde_json::Result<T>) -> Result<T> {
    value.map_err(|error| error.to_string())
}

fn fields(object: &Object) -> Result<Vec<Box<RawValue>>> {
    object.get("cues").map_or_else(
        || Ok(Vec::new()),
        |value| json(serde_json::from_str(value.get())),
    )
}

fn put<T: Serialize>(obj: &mut Object, key: &str, value: &T) -> Result<()> {
    obj.insert(key.to_owned(), json(to_raw_value(value))?);
    Ok(())
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
enum Edit {
    Title {
        title: String,
    },
    Cue {
        index: usize,
        name: Option<String>,
        description: Option<String>,
        enabled: Option<bool>,
        trigger: Option<TriggerMode>,
        delay: Option<Timespan>,
        text: Option<String>,
    },
    Add {
        text: bool,
    },
}

struct Document {
    raw: Object,
    show: ShowFile,
    version: i32,
}

impl Document {
    fn read(source: &str) -> Result<Self> {
        if source.len() > MAX_BYTES {
            return Err("This show exceeds the 2 MiB project limit.".into());
        }
        let raw: Object = json(serde_json::from_str(source))?;
        let version = raw.get("file_format_version").map_or_else(
            || Ok(FILE_FORMAT_VERSION),
            |value| json(serde_json::from_str(value.get())),
        )?;
        let show = json(parse_show_file(source))?;
        if show.cues.len() > MAX_CUES {
            return Err("This show exceeds the 4,000-cue editor limit.".into());
        }
        Ok(Self { raw, show, version })
    }

    fn edit(&mut self, edit: Edit) -> Result<()> {
        if self.version != FILE_FORMAT_VERSION {
            return Err(format!(
                "Editing requires show format {FILE_FORMAT_VERSION}."
            ));
        }
        // Keep each untouched JSON value in its original form, including large
        // numeric literals and fields that the typed native model ignores.
        let mut raw = self.raw.clone();
        match edit {
            Edit::Title { title } => {
                let mut settings: Object = raw.get("show_settings").map_or_else(
                    || Ok(Object::new()),
                    |settings| json(serde_json::from_str(settings.get())),
                )?;
                put(&mut settings, "title", &title)?;
                put(&mut raw, "show_settings", &settings)?;
            }
            Edit::Cue {
                index,
                name,
                description,
                enabled,
                trigger,
                delay,
                text,
            } => {
                let mut cues = fields(&raw)?;
                let entry = cues.get_mut(index).ok_or("Choose a cue first.")?;
                let mut cue: Object = json(serde_json::from_str(entry.get()))?;
                if let Some(value) = name {
                    put(&mut cue, "name", &value)?;
                }
                if let Some(value) = description {
                    put(&mut cue, "description", &value)?;
                }
                if let Some(value) = enabled {
                    put(&mut cue, "enabled", &value)?;
                }
                if let Some(value) = trigger {
                    put(&mut cue, "trigger", &value)?;
                }
                if let Some(value) = delay {
                    put(&mut cue, "delay", &value)?;
                }
                if let Some(value) = text {
                    if !matches!(self.show.cues[index], Cue::Text { .. }) {
                        return Err("Choose a text cue to change its text.".into());
                    }
                    put(&mut cue, "text", &value)?;
                }
                *entry = json(to_raw_value(&cue))?;
                put(&mut raw, "cues", &cues)?;
            }
            Edit::Add { text } => {
                let mut cues = fields(&raw)?;
                if cues.len() >= MAX_CUES {
                    return Err("This show already has 4,000 cues.".into());
                }
                if self
                    .show
                    .cues
                    .iter()
                    .map(Cue::qid)
                    .max()
                    .is_some_and(|id| id.checked_add(1.into()).is_none())
                {
                    return Err("The next cue number exceeds the supported range.".into());
                }
                let base = CueBase {
                    qid: self.show.choose_qid(None),
                    name: if text { "Text".into() } else { "Marker".into() },
                    ..CueBase::default()
                };
                let cue = if text {
                    Cue::Text {
                        base,
                        text: String::new(),
                        font_size: 48.0,
                        font_colour: cuepool_core::SerializedColour::WHITE,
                        fit: Default::default(),
                        font: String::new(),
                    }
                } else {
                    Cue::Dummy { base }
                };
                cues.push(json(to_raw_value(&cue))?);
                put(&mut raw, "cues", &cues)?;
            }
        }
        *self = Self::read(&json(serde_json::to_string_pretty(&raw))?)?;
        Ok(())
    }

    fn view(&self) -> Result<String> {
        #[derive(Serialize)]
        struct Row<'a> {
            cue_type: &'static str,
            qid: String,
            parent: Option<String>,
            name: &'a str,
            description: &'a str,
            enabled: bool,
            trigger: TriggerMode,
            delay: String,
            text: Option<&'a str>,
        }
        #[derive(Serialize)]
        struct View<'a> {
            title: &'a str,
            version: i32,
            editable: bool,
            cues: Vec<Row<'a>>,
        }
        let cues = self
            .show
            .cues
            .iter()
            .map(|cue| {
                let base = cue.base();
                let (cue_type, text) = match cue {
                    Cue::Group { .. } => ("Group", None),
                    Cue::Dummy { .. } => ("Marker", None),
                    Cue::Sound { .. } => ("Sound", None),
                    Cue::TimeCode { .. } => ("Timecode", None),
                    Cue::Stop { .. } => ("Stop", None),
                    Cue::Volume { .. } => ("Volume", None),
                    Cue::Video { .. } => ("Video", None),
                    Cue::Network { .. } => ("Network", None),
                    Cue::Text { text, .. } => ("Text", Some(text.as_str())),
                    Cue::Image { .. } => ("Image", None),
                    Cue::Goto { .. } => ("Go To", None),
                    Cue::PixelMap { .. } => ("Pixel Map", None),
                    Cue::Lighting { .. } => ("Lighting", None),
                    Cue::DmxShow { .. } => ("DMX Show", None),
                };
                Row {
                    cue_type,
                    qid: base.qid.to_string(),
                    parent: base.parent.map(|id| id.to_string()),
                    name: &base.name,
                    description: &base.description,
                    enabled: base.enabled,
                    trigger: base.trigger,
                    delay: base.delay.to_csharp_string(),
                    text,
                }
            })
            .collect();
        json(serde_json::to_string(&View {
            title: &self.show.show_settings.title,
            version: self.version,
            editable: self.version == FILE_FORMAT_VERSION,
            cues,
        }))
    }
}

fn js(error: String) -> JsValue {
    JsValue::from_str(&error)
}

#[wasm_bindgen]
pub struct Project(Document);

#[wasm_bindgen]
impl Project {
    pub fn create() -> std::result::Result<Project, JsValue> {
        let source = json(serde_json::to_string(&ShowFile::default())).map_err(js)?;
        Self::open(&source)
    }

    pub fn open(source: &str) -> std::result::Result<Project, JsValue> {
        Document::read(source).map(Self).map_err(js)
    }

    pub fn view(&self) -> std::result::Result<String, JsValue> {
        self.0.view().map_err(js)
    }

    pub fn edit(&mut self, command: &str) -> std::result::Result<(), JsValue> {
        let edit = json(serde_json::from_str(command)).map_err(js)?;
        self.0.edit(edit).map_err(js)
    }

    pub fn document(&self) -> std::result::Result<String, JsValue> {
        if self.0.version != FILE_FORMAT_VERSION {
            return Err(js("Use native CuePool to save this show format.".into()));
        }
        json(serde_json::to_string_pretty(&self.0.raw)).map_err(js)
    }
}
