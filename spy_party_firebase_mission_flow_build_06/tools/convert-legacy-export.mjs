import fs from "node:fs";
import path from "node:path";

const sourceArg = process.argv[2];
const outputArg =
  process.argv[3] ||
  "../data/master.from-legacy.json";

if (!sourceArg) {
  console.error(
    "Usage: node convert-legacy-export.mjs <legacy.json> [output.json]"
  );
  process.exit(1);
}

const sourcePath =
  path.resolve(
    process.cwd(),
    sourceArg
  );

const outputPath =
  path.resolve(
    process.cwd(),
    outputArg
  );

const legacy =
  JSON.parse(
    fs.readFileSync(
      sourcePath,
      "utf8"
    )
  );

const sheets =
  legacy.sheets || {};

const clean =
  value =>
    String(
      value == null
        ? ""
        : value
    ).trim();

const truthy =
  value =>
    [
      "TRUE",
      "1",
      "YES",
      "OUI",
      "Y"
    ].includes(
      clean(value)
        .toUpperCase()
    );

function pick(
  row,
  ...keys
) {
  for (const key of keys) {
    if (
      Object.prototype
        .hasOwnProperty.call(
          row,
          key
        ) &&
      clean(row[key]) !== ""
    ) {
      return row[key];
    }
  }

  return "";
}

const agencyOrder = [
  "SIS",
  "CIA",
  "KGB",
  "SDECE"
];

const canonicalColors = {
  SIS: "#E2C46D",
  CIA: "#7FC6F2",
  KGB: "#F07872",
  SDECE: "#A8C993"
};

const agencies =
  (sheets.AGENCIES || [])
    .map(
      (row, index) => {
        const id =
          clean(
            pick(
              row,
              "agency_id",
              "agencyId",
              "id"
            )
          ).toUpperCase();

        return {
          id,
          name:
            clean(
              pick(
                row,
                "agency_name",
                "name"
              )
            ) || id,

          color:
            canonicalColors[id] ||
            clean(
              pick(
                row,
                "accent_color",
                "color"
              )
            ) ||
            "#D6B15E",

          logoUrl:
            clean(
              pick(
                row,
                "logo_url",
                "logoUrl"
              )
            ),

          backgroundUrl:
            clean(
              pick(
                row,
                "background_url",
                "backgroundUrl"
              )
            ),

          description:
            clean(
              pick(
                row,
                "description",
                "agency_description"
              )
            ),

          approachPhrase:
            clean(
              pick(
                row,
                "approach_phrase",
                "approachPhrase"
              )
            ),

          confirmationPhrase:
            clean(
              pick(
                row,
                "confirmation_phrase",
                "confirmationPhrase"
              )
            ),

          gesture:
            clean(
              pick(
                row,
                "gesture"
              )
            ),

          operationalCode:
            clean(
              pick(
                row,
                "operational_code",
                "operationalCode"
              )
            ),

          sortOrder:
            agencyOrder.indexOf(id) >= 0
              ? agencyOrder.indexOf(id) + 1
              : index + 1
        };
      }
    )
    .filter(row => row.id);

const agentCounters = {};

const agents =
  (sheets.AGENTS || [])
    .map(row => {
      const agencyId =
        clean(
          pick(
            row,
            "agency_id",
            "agencyId"
          )
        ).toUpperCase();

      const agentCode =
        clean(
          pick(
            row,
            "agent_code",
            "agentCode",
            "matricule"
          )
        );

      agentCounters[agencyId] =
        (
          agentCounters[agencyId] ||
          0
        ) + 1;

      /*
       * IMPORTANT :
       * AGENTS.active correspond à la SESSION Apps Script actuelle
       * (ex. seulement 40 cartes actives).
       * Cela ne doit JAMAIS désactiver les autres cartes dans le MASTER Firebase.
       *
       * Seule une éventuelle vraie colonne "enabled" peut désactiver
       * définitivement une carte MASTER.
       */
      const explicitEnabled =
        clean(
          pick(
            row,
            "enabled"
          )
        );

      return {
        id:
          `${agencyId}-${agentCode}`,

        agencyId,
        agentCode,

        qrToken:
          clean(
            pick(
              row,
              "qr_token",
              "token",
              "qrToken"
            )
          ),

        sortOrder:
          agentCounters[agencyId],

        enabled:
          explicitEnabled === ""
            ? true
            : truthy(
                explicitEnabled
              )
      };
    })
    .filter(row =>
      row.agencyId &&
      row.agentCode &&
      row.qrToken
    );

const intelCounters = {};

const intelPool =
  (sheets.INTEL_POOL || [])
    .map(
      (row, index) => {
        const preferredAgency =
          clean(
            pick(
              row,
              "preferred_agency",
              "preferredAgency"
            )
          ).toUpperCase();

        intelCounters[
          preferredAgency
        ] =
          (
            intelCounters[
              preferredAgency
            ] ||
            0
          ) + 1;

        return {
          id:
            clean(
              pick(
                row,
                "intel_pool_id",
                "id"
              )
            ) ||
            `PI${String(index + 1).padStart(3, "0")}`,

          intelValue:
            clean(
              pick(
                row,
                "intel_value",
                "intelValue"
              )
            ),

          category:
            clean(
              pick(
                row,
                "category"
              )
            ),

          priority:
            clean(
              pick(
                row,
                "priority"
              )
            ),

          preferredAgency,
          sortOrder:
            intelCounters[
              preferredAgency
            ],

          enabled:
            clean(
              pick(
                row,
                "active",
                "enabled"
              )
            ) === ""
              ? true
              : truthy(
                  pick(
                    row,
                    "active",
                    "enabled"
                  )
                ),

          notes:
            clean(
              pick(
                row,
                "notes"
              )
            )
        };
      }
    )
    .filter(row =>
      row.id &&
      row.intelValue
    );

const locations =
  (sheets.LOCATIONS || [])
    .map(row => {
      const id =
        clean(
          pick(
            row,
            "location_id",
            "id"
          )
        ).toUpperCase();

      return {
        id,

        name:
          clean(
            pick(
              row,
              "location_name",
              "name"
            )
          ) || id,

        description:
          clean(
            pick(
              row,
              "description",
              "location_description"
            )
          ),

        imageUrl:
          clean(
            pick(
              row,
              "image_url",
              "imageUrl"
            )
          ),

        enabled:
          clean(
            pick(
              row,
              "active",
              "enabled"
            )
          ) === ""
            ? true
            : truthy(
                pick(
                  row,
                  "active",
                  "enabled"
                )
              )
      };
    })
    .filter(row => row.id);

const missionTemplates =
  (sheets.MISSIONS || [])
    .map(row => {
      const id =
        clean(
          pick(
            row,
            "mission_id",
            "id"
          )
        ).toUpperCase();

      const raw = {};

      Object.entries(row)
        .forEach(
          ([key, value]) => {
            raw[key] =
              clean(value);
          }
        );

      return {
        id,

        name:
          clean(
            pick(
              row,
              "mission_name",
              "name",
              "title"
            )
          ) || id,

        scope:
          clean(
            pick(
              row,
              "scope"
            )
          ).toUpperCase(),

        type:
          clean(
            pick(
              row,
              "mission_type",
              "type"
            )
          ).toUpperCase(),

        pointsAgent:
          Number(
            pick(
              row,
              "points_agent",
              "pointsAgent"
            ) || 0
          ),

        pointsAgency:
          Number(
            pick(
              row,
              "points_agency",
              "pointsAgency"
            ) || 0
          ),

        prerequisite:
          clean(
            pick(
              row,
              "prerequisite",
              "prerequisite_id"
            )
          ),

        intelRewardId:
          clean(
            pick(
              row,
              "intel_reward_id",
              "intelRewardId"
            )
          ),

        enabled:
          clean(
            pick(
              row,
              "active",
              "enabled"
            )
          ) === ""
            ? true
            : truthy(
                pick(
                  row,
                  "active",
                  "enabled"
                )
              ),

        // Copie brute des colonnes actuelles du Sheet.
        legacy:
          raw
      };
    })
    .filter(row => row.id);

const configRows =
  sheets.CONFIG || [];

const config = {
  productName:
    "Spy Party",

  minPlayers:
    12,

  maxPlayers:
    120,

  maxActivePersonalMissions:
    Number(
      configRows.length
        ? (
            pick(
              configRows[0],
              "max_active_missions",
              "maxActiveMissions"
            ) ||
            3
          )
        : 3
    ),

  agencyOrder
};

const result = {
  meta: {
    schemaVersion:
      "0.1.1",

    source:
      `Legacy export ${legacy.exportedAt || ""}`,

    legacySpreadsheetName:
      legacy.spreadsheetName || ""
  },

  config,
  agencies,
  agents,
  intelPool,
  locations,
  missionTemplates,

  legacyIntel:
    sheets.INTEL || []
};

fs.writeFileSync(
  outputPath,
  JSON.stringify(
    result,
    null,
    2
  ),
  "utf8"
);

console.log(
  `Créé : ${outputPath}`
);

console.log(
  `Agences : ${agencies.length}`
);

console.log(
  `Agents : ${agents.length}`
);

console.log(
  `Agents enabled : ${agents.filter(row => row.enabled).length}`
);

console.log(
  `Intel pool : ${intelPool.length}`
);

console.log(
  `Lieux : ${locations.length}`
);

console.log(
  `Missions : ${missionTemplates.length}`
);

if (agents.length !== 120) {
  console.warn(
    `ATTENTION : ${agents.length} agents exportés au lieu des 120 attendus.`
  );
}
