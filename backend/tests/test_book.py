"""Offline regression tests. Run python -m unittest discover -s tests from backend."""
from base64 import b64decode
from datetime import datetime, timedelta
from io import BytesIO
import json
from unittest import TestCase
from unittest.mock import patch

from docx import Document
from pydantic import ValidationError

from app import amap, book, operations, providers
from app.planner_models import TripIntent


class DecisionBookTest(TestCase):
    def setUp(self):
        self.now = datetime.now(amap.CHINA_TIME)
        self.day = (self.now + timedelta(days=1)).date().isoformat()
        self.state = operations.project_state("山地拍摄", "测试", [])
        self.ctx = self.state["planning_context"] = {"compare":True, "min_temperature_c":0}
        mock = patch("app.amap.static_snapshot", side_effect=amap.AmapError("offline"))
        mock.start()
        self.addCleanup(mock.stop)

    def route(self, option, day=1, low=2, seconds=3600):
        stamp = self.now.isoformat()
        forecast = {"location":"起点", "area":"测试区", "visit_date":self.day,
                    "days":[{"date":self.day,"low":str(low),"high":"6","day":"晴","night":"晴"}],
                    "live":{"temperature":"20","weather":"晴"},"reported_at":stamp}
        plan = {"number":1, "waypoints":["起点","终点"],"segments":[], "destination":"终点",
                "shape":[[107.4,28],[108+day/10,28.8]],"data_source":"测试", "duration_s":seconds,
                "brief":{"day":day, "option":option}, "distance_m":day*10000,
                "conditions":{"checked_at":stamp,"forecasts":[forecast,{**forecast,"location":"终点"}]},
                "advice":{"provider":"测试","based_on":stamp,"text":"旧线建议"}}
        r = operations.project_route(f"路线{day}",option,plan)
        self.state["routes"].append(r)
        return plan

    def lead(self):
        return book.build(self.state)["sections"][0]["blocks"][0]["text"]

    def test_hard_floor_wins_over_model_and_current_weather(self):
        a = self.route("甲",low=-5)
        a["advice"]["comparison"]={"reason":"仍推荐","switch":""}
        self.route("乙",low=-1)
        self.assertIn("改期",self.lead())
        self.assertNotIn("仍推荐",self.lead())
        a["conditions"]["forecasts"][0]["visit_date"] = None
        self.assertNotIn("优先核验甲",self.lead())

    def test_out_of_window_and_stale(self):
        plan = self.route("甲")
        self.route("乙",low=0)
        plan["conditions"]["forecasts"][0]["days"][0]["date"]="2000-01-01"
        self.assertIn("优先核验乙",self.lead())
        obs = {**plan["conditions"], "route_id":self.state["routes"][0]["id"],"number":1,
               "checked_at":(self.now+timedelta(minutes=2)).isoformat()}
        self.state["monitor"]["observations"]=[obs]
        self.assertIn("监测数据有变化",self.lead())

    def test_parallel_crews_and_closure(self):
        self.route("甲")["waypoints"][1]="场地（暂停营业）"
        self.route("乙")
        self.assertIn("优先核验乙",self.lead())
        self.ctx["compare"]=False
        self.assertIn("各组独立",self.lead())

    def test_multi_day_maps_and_editable_word(self):
        self.route("甲",day=2,seconds=1800)
        self.route("乙",day=1,seconds=2400)
        self.route("甲",day=1)
        self.route("乙",day=2)
        data=book.package(self.state)
        doc=Document(BytesIO(b64decode(data["word"])))
        self.assertEqual(len(doc.inline_shapes),6)
        self.assertIn("30.0 公里",doc.tables[1].cell(1,1).text)
        text="\n".join(p.text for p in doc.paragraphs)
        self.assertIn("D1 乙少用",text)
        self.assertIn("D2 甲少用",text)
        self.assertTrue(all("仅示轨迹" in i["caption"] for s in data["sections"]
                            for b in s["blocks"] for i in b.get("items",[])))

    def test_invalid_extras_do_not_break_routing(self):
        raw={"title":"测试","campaign":{"ideas":[{"unexpected":"x"}]},
             "lines":[{"name":"试拍","venue":{"name":"入口","hours":None},
                       "stops":[{"name":"甲"},{"name":"乙"}]}]}
        plan=providers.read_response(TripIntent,json.dumps(raw))
        self.assertIsNone(plan.campaign)
        self.assertEqual(plan.lines[0].venue.hours,"")
        raw["lines"][0]["stops"]=[]
        with self.assertRaises(ValidationError):
            providers.read_response(TripIntent,json.dumps(raw))
